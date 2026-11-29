// GET /api/drinks/* : picks, lookup, candidates. Public (D8 #4), cached in Blobs, Free-plan rate-limit rule 2.
// Data comes only from TheCocktailDB through _shared/cocktaildb.ts; this file never fills a gap in a recipe.
// Notes: knowledge/api-integration-expert/docs/thecocktaildb-api.md, docs/notes/classic-picks-ids.md.
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { IBA_CLASSICS, classicPicksFor } from "../../src/data/classic-picks.ts";
import { canonical, expandBar } from "../../src/lib/match.ts";
import { BLOB_STORES, blobKeys } from "../../src/shared/contracts/blobs";
import { dayOf, CONTRACT_VERSION } from "../../src/shared/contracts/common";
import {
  CandidatesQuery, LookupQuery, MAX_CANDIDATES, Recipe, candidatesQueryFrom, normaliseIngredients,
  type CandidatesResponse, type LookupResponse, type PicksResponse,
} from "../../src/shared/contracts/drinks";
import { ERROR_STATUS, errorBody, type ErrorCode } from "../../src/shared/contracts/errors";
import { CocktailDbError, createCocktailDbClient, toApiErrorCode } from "./_shared/cocktaildb";

export const config: Config = {
  path: "/api/drinks/*",
  method: ["GET"],
  // Free-plan rule 2 (D3, D8 #5). The only other rule is on /api/vision.
  rateLimit: { windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

// ---------- limits ----------
export const REQUEST_DEADLINE_MS = 25_000;
export const MAX_IN_FLIGHT = 4;
const POPULAR_COUNT = 10;
const HOUR = 3_600_000;
export const TTL = { lookup: 7 * 24 * HOUR, filter: 24 * HOUR, picks: 24 * HOUR } as const;

// ---------- dependencies (tests inject fakes) ----------
export type CacheStore = {
  get(key: string, opts: { type: "json" }): Promise<unknown>;
  setJSON(key: string, value: unknown): Promise<unknown>;
};
export type DrinksDeps = {
  env: Record<string, string | undefined>;
  fetchImpl: typeof fetch | undefined;
  store: () => CacheStore;
  now: () => Date;
  deadlineMs: number;
  sleep: (ms: number) => Promise<void>;
};
const realDeps = (): DrinksDeps => ({
  env: process.env,
  fetchImpl: undefined,
  store: () => getStore({ name: BLOB_STORES.cocktaildb }) as unknown as CacheStore,
  now: () => new Date(),
  deadlineMs: REQUEST_DEADLINE_MS,
  sleep: (ms) => new Promise<void>((r) => setTimeout(r, ms)),
});

// ---------- responses ----------
const BASE_HEADERS = { "content-type": "application/json; charset=utf-8", "x-content-type-options": "nosniff" } as const;
const CACHE = {
  picks: "public, max-age=300, stale-while-revalidate=3600",
  lookup: "public, max-age=3600, stale-while-revalidate=86400",
  candidates: "public, max-age=300, stale-while-revalidate=600",
  partial: "public, max-age=30",
} as const;

function ok(body: unknown, cacheControl: string): Response {
  return new Response(JSON.stringify(body), { status: 200, headers: { ...BASE_HEADERS, "cache-control": cacheControl } });
}
function fail(code: ErrorCode, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(errorBody(code, message)), {
    status: ERROR_STATUS[code],
    headers: { ...BASE_HEADERS, "cache-control": "no-store", ...extra },
  });
}
const MESSAGES: Partial<Record<ErrorCode, string>> = {
  upstream_unavailable: "The recipe book isn't reachable right now. Please try again in a moment.",
  upstream_timeout: "The recipe book took too long to answer. Please try again.",
  bad_request: "That request wasn't valid.",
};
function upstreamFailure(e: unknown): Response {
  const code: ErrorCode = e instanceof CocktailDbError ? toApiErrorCode(e.code) : "upstream_unavailable";
  console.error(`drinks: upstream ${e instanceof CocktailDbError ? e.code : "error"}`); // code only, never the key or URL
  return fail(code, MESSAGES[code] ?? MESSAGES.upstream_unavailable!);
}

// ---------- Blobs cache (best effort: a cache failure never fails a request) ----------
type Entry = { at: number; data: unknown };
const tier = (key: string, premium: boolean) => `${key}:${premium ? "premium" : "free"}`;

async function readCache(store: CacheStore, key: string, ttlMs: number, nowMs: number): Promise<unknown> {
  try {
    const raw = await store.get(key, { type: "json" });
    if (!raw || typeof raw !== "object") return undefined;
    const e = raw as Partial<Entry>;
    if (typeof e.at !== "number" || nowMs - e.at > ttlMs || nowMs < e.at - 60_000) return undefined;
    return e.data;
  } catch {
    console.error("drinks: cache read failed");
    return undefined;
  }
}
async function writeCache(store: CacheStore, key: string, data: unknown, nowMs: number): Promise<void> {
  try {
    await store.setJSON(key, { at: nowMs, data } satisfies Entry);
  } catch {
    console.error("drinks: cache write failed");
  }
}

// ---------- small helpers ----------
type Deadline = { expired(): boolean; remaining(): number; race<T>(p: Promise<T>): Promise<{ done: true; value: T } | { done: false }> };
function makeDeadline(ms: number): Deadline {
  const end = Date.now() + ms;
  return {
    expired: () => Date.now() >= end,
    remaining: () => Math.max(0, end - Date.now()),
    race: <T,>(p: Promise<T>) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const t = new Promise<{ done: false }>((r) => { timer = setTimeout(() => r({ done: false }), Math.max(0, end - Date.now())); });
      return Promise.race([p.then((value) => ({ done: true as const, value })), t]).finally(() => clearTimeout(timer));
    },
  };
}

/** Run jobs with at most `limit` in flight; stop starting new ones when the deadline passes. Never rejects. */
async function runPool<T>(jobs: readonly (() => Promise<T>)[], limit: number, dl: Deadline): Promise<{ values: (T | undefined)[]; errors: unknown[]; skipped: number }> {
  const values: (T | undefined)[] = new Array<T | undefined>(jobs.length).fill(undefined);
  const errors: unknown[] = [];
  let next = 0;
  let skipped = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const i = next++;
      const job = jobs[i];
      if (!job) return;
      if (dl.expired()) { skipped++; continue; }
      const p = job().catch((e: unknown) => { errors.push(e); return undefined; });
      const r = await dl.race(p);
      if (r.done) values[i] = r.value;
      else skipped++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, jobs.length) }, () => worker()));
  return { values, errors, skipped };
}

const asRecipe = (v: unknown): Recipe | null => {
  const r = Recipe.safeParse(v);
  return r.success ? r.data : null;
};
const asIds = (v: unknown): string[] | null => (Array.isArray(v) && v.every((x) => typeof x === "string" && /^\d{1,10}$/.test(x)) ? (v as string[]) : null);

// ---------- core ----------
type Client = ReturnType<typeof createCocktailDbClient>;
type Ctx = { client: Client; store: CacheStore; premium: boolean; now: Date; dl: Deadline; /** first phase (filters, searches) ends early so lookups keep some time */ dlFirst: Deadline };

/** Full recipe by id: Blobs first, then TheCocktailDB. null = not found. Rows that fail the contract count as not found. */
async function lookupCached(c: Ctx, id: string): Promise<Recipe | null> {
  const key = tier(blobKeys.lookup(id), c.premium);
  const hit = asRecipe(await readCache(c.store, key, TTL.lookup, c.now.getTime()));
  if (hit && hit.id === id) return hit;
  const fresh = await c.client.lookup(id);
  const valid = fresh ? asRecipe(fresh) : null;
  if (fresh && !valid) console.error("drinks: a recipe failed the contract and was skipped");
  if (valid) await writeCache(c.store, key, valid, c.now.getTime());
  return valid;
}

async function lookupMany(c: Ctx, ids: readonly string[]): Promise<{ recipes: Recipe[]; errors: unknown[]; complete: boolean }> {
  const { values, errors, skipped } = await runPool(ids.map((id) => () => lookupCached(c, id)), MAX_IN_FLIGHT, c.dl);
  const recipes = values.filter((r): r is Recipe => !!r);
  return { recipes, errors, complete: errors.length === 0 && skipped === 0 && recipes.length === ids.length };
}

/** Pick the failure to report: all-timeouts is 504, anything else 502. `fallback` applies when no error was recorded. */
const errorResponseFor = (errors: readonly unknown[], fallback: CocktailDbError = new CocktailDbError("unavailable", "no data")): Response =>
  upstreamFailure(errors.length > 0 && errors.every((e) => e instanceof CocktailDbError && e.code === "timeout") ? errors[0] : errors[0] ?? fallback);

async function picks(c: Ctx): Promise<Response> {
  const day = dayOf(c.now);
  const tried: unknown[] = [];

  for (const kind of c.premium ? (["popular", "classic"] as const) : (["classic"] as const)) {
    const key = tier(blobKeys.picks(kind, day), c.premium);
    const cached = await readCache(c.store, key, TTL.picks, c.now.getTime());
    const list = Array.isArray(cached) ? cached.map(asRecipe) : null;
    if (list && list.length > 0 && list.every((r) => r)) {
      return ok({ version: CONTRACT_VERSION, kind, day, drinks: list as Recipe[] } satisfies PicksResponse, CACHE.picks);
    }
    let ids: string[];
    if (kind === "popular") {
      try {
        const r = await c.dl.race(c.client.popular());
        ids = r.done ? r.value.map((d) => d.id).slice(0, POPULAR_COUNT) : [];
      } catch (e) {
        tried.push(e);
        continue; // Premium list unavailable: fall back to the classic rotation
      }
      if (ids.length === 0) continue;
    } else {
      ids = classicPicksFor(c.now);
    }
    const { recipes, errors, complete } = await lookupMany(c, ids);
    if (recipes.length === 0) {
      tried.push(...errors);
      continue;
    }
    const body = { version: CONTRACT_VERSION, kind, day, drinks: recipes.slice(0, 20) } satisfies PicksResponse;
    if (complete) await writeCache(c.store, key, body.drinks, c.now.getTime());
    return ok(body, complete ? CACHE.picks : CACHE.partial);
  }
  return errorResponseFor(tried);
}

async function lookup(c: Ctx, id: string): Promise<Response> {
  try {
    const r = await lookupCached(c, id);
    if (!r) return fail("not_found", "We couldn't find that drink.");
    return ok({ version: CONTRACT_VERSION, drink: r } satisfies LookupResponse, CACHE.lookup);
  } catch (e) {
    return upstreamFailure(e);
  }
}

type Found = { ids: Set<string>; recipes: Map<string, Recipe> };

/** Candidate-list shaping (Lou F2). */
export const CLASSIC_SLOTS = 10; // of MAX_CANDIDATES, kept for IBA classics that use the user's ingredients
export const MAX_COLD_CLASSIC_LOOKUPS = 8; // upstream lookups for classics not yet cached, per request
export const MAX_QUERIES = 16; // ingredient names sent upstream (user's names plus what they imply)
const MAX_PAIRS = 5;
const CLASSIC_IDS: ReadonlySet<string> = new Set(IBA_CLASSICS.map((c) => c.id));
const SPIRITS = new Set(["gin", "vodka", "light rum", "dark rum", "rum", "whiskey", "bourbon", "scotch", "blended whiskey", "tequila", "brandy", "cognac", "mezcal", "pisco", "cachaca", "rye whiskey"]);

/** Query names: each user ingredient and what it implies (lime also queries lime juice), mapped back to the user's name. */
export function queryPlan(names: readonly string[]): Map<string, Set<string>> {
  const plan = new Map<string, Set<string>>();
  const add = (q: string, origin: string) => {
    if (!plan.has(q) && plan.size >= MAX_QUERIES) return;
    (plan.get(q) ?? plan.set(q, new Set()).get(q)!).add(origin);
  };
  for (const n of names) add(canonical(n), n); // user's own names first, so the cap trims implied ones
  for (const n of names) for (const x of expandBar([n])) add(x, n);
  return plan;
}

/** Premium pairs: the top spirit with each other ingredient (never the whole list at once). */
export function premiumPairs(queries: readonly string[]): string[][] {
  const anchor = queries.find((q) => SPIRITS.has(q)) ?? queries[0];
  if (!anchor) return [];
  return queries.filter((q) => q !== anchor).slice(0, MAX_PAIRS).map((q) => [anchor, q]);
}

const numId = (id: string) => Number(id);

async function candidates(c: Ctx, names: readonly string[]): Promise<Response> {
  const nowMs = c.now.getTime();
  const plan = queryPlan(names);
  const queries = [...plan.keys()];
  const perQuery = new Map<string, Set<string>>(); // query -> ids that list it
  const known = new Map<string, Recipe>(); // full records we already have
  const errors: unknown[] = [];
  const toFetch: string[] = [];

  for (const q of queries) {
    const cached = asIds(await readCache(c.store, tier(blobKeys.filterByIngredient(q), c.premium), TTL.filter, nowMs));
    if (cached) perQuery.set(q, new Set(cached));
    else toFetch.push(q);
  }

  // Upstream jobs, one request each. Free key: filter.php?i= returns a single row (verified), so we add
  // search.php?s= (drinks with the ingredient in the name). Premium: complete single filters + a few pair filters.
  const found = new Map<string, Found>(toFetch.map((n) => [n, { ids: new Set<string>(), recipes: new Map<string, Recipe>() }]));
  const okParts = new Map<string, number>();
  const jobs: (() => Promise<void>)[] = [];
  const parts = c.premium ? 1 : 2;
  for (const name of toFetch) {
    const f = found.get(name)!;
    jobs.push(async () => {
      for (const s of await c.client.filterByIngredient(name)) f.ids.add(s.id);
      okParts.set(name, (okParts.get(name) ?? 0) + 1);
    });
    if (!c.premium) {
      jobs.push(async () => {
        for (const r of await c.client.search(name)) {
          const valid = asRecipe(r);
          if (valid) { f.ids.add(valid.id); f.recipes.set(valid.id, valid); }
        }
        okParts.set(name, (okParts.get(name) ?? 0) + 1);
      });
    }
  }
  const pairHits = new Map<string, number>(); // id -> pair filters that list it
  if (c.premium) {
    for (const pair of premiumPairs(queries)) {
      jobs.push(async () => { for (const s of await c.client.filterByIngredients(pair)) pairHits.set(s.id, (pairHits.get(s.id) ?? 0) + 1); });
    }
  }
  const res = await runPool(jobs, MAX_IN_FLIGHT, c.dlFirst);
  errors.push(...res.errors);

  for (const name of toFetch) {
    const f = found.get(name)!;
    perQuery.set(name, f.ids);
    for (const [id, r] of f.recipes) known.set(id, r);
    if (okParts.get(name) === parts) {
      await writeCache(c.store, tier(blobKeys.filterByIngredient(name), c.premium), [...f.ids], nowMs); // only complete results are cached
    }
  }
  // Records from name searches are full recipes: keep them for 7 days so lookup and picks reuse them.
  for (const [id, r] of known) await writeCache(c.store, tier(blobKeys.lookup(id), c.premium), r, nowMs);

  // Score from the filters: how many of the user's own ingredients list the drink (an implied name counts for its origin).
  const originIds = new Map<string, Set<string>>();
  for (const [q, ids] of perQuery) for (const origin of plan.get(q) ?? []) {
    const set = originIds.get(origin) ?? originIds.set(origin, new Set()).get(origin)!;
    for (const id of ids) set.add(id);
  }
  const filterScore = new Map<string, number>();
  for (const ids of originIds.values()) for (const id of ids) filterScore.set(id, (filterScore.get(id) ?? 0) + 1);
  for (const [id, n] of pairHits) filterScore.set(id, (filterScore.get(id) ?? 0) + 50 * n);

  // Same score from a full recipe (used for classics, which no filter listed): user ingredients the recipe uses.
  const originSets = names.map((n) => expandBar([n]));
  const recipeHits = (r: Recipe): number => {
    const have = new Set(r.ingredients.map((i) => canonical(i.name)));
    return originSets.filter((set) => [...set].some((x) => have.has(x))).length;
  };
  const scoreOf = (r: Recipe): number => Math.max(filterScore.get(r.id) ?? 0, recipeHits(r));

  // IBA classics by id (7-day lookup cache). Warm ones cost nothing; cold ones are capped per request.
  const warm: Recipe[] = [];
  const cold: string[] = [];
  const wanted = IBA_CLASSICS.map((cl) => cl.id).filter((id) => !known.has(id));
  for (let i = 0; i < wanted.length; i += 20) {
    const chunk = wanted.slice(i, i + 20);
    const hits = await Promise.all(chunk.map(async (id) => asRecipe(await readCache(c.store, tier(blobKeys.lookup(id), c.premium), TTL.lookup, nowMs))));
    chunk.forEach((id, k) => {
      const r = hits[k];
      if (r && r.id === id) { known.set(id, r); warm.push(r); } else cold.push(id);
    });
  }
  for (const id of CLASSIC_IDS) { const r = known.get(id); if (r && !warm.includes(r)) warm.push(r); } // classics found by name search
  const coldIds = cold.slice(0, MAX_COLD_CLASSIC_LOOKUPS);
  const warmQualifying = warm.filter((r) => scoreOf(r) > 0).length;

  // General picks: best by filter score, id as the tie-break until the recipes are in; leave room for the classics.
  const classicRoom = Math.min(CLASSIC_SLOTS, warmQualifying + coldIds.length);
  const general = [...filterScore.entries()]
    .filter(([id]) => !(CLASSIC_IDS.has(id) && known.has(id)))
    .sort((a, b) => b[1] - a[1] || numId(a[0]) - numId(b[0]))
    .slice(0, MAX_CANDIDATES - classicRoom)
    .map(([id]) => id);
  const need = general.filter((id) => !known.has(id));
  const looked = await lookupMany(c, [...need, ...coldIds.filter((id) => !need.includes(id))]);
  errors.push(...looked.errors);

  const pool = new Map<string, Recipe>();
  for (const id of general) { const r = known.get(id); if (r) pool.set(id, r); }
  for (const r of [...warm, ...looked.recipes]) pool.set(r.id, r);
  const cmp = (a: Recipe, b: Recipe) => scoreOf(b) - scoreOf(a) || a.ingredients.length - b.ingredients.length || numId(a.id) - numId(b.id);
  const everything = [...pool.values()].filter((r) => scoreOf(r) > 0 || general.includes(r.id));
  const classics = everything.filter((r) => CLASSIC_IDS.has(r.id)).sort(cmp).slice(0, CLASSIC_SLOTS);
  const taken = new Set(classics.map((r) => r.id));
  const rest = everything.filter((r) => !taken.has(r.id)).sort(cmp).slice(0, MAX_CANDIDATES - classics.length);
  const drinks = [...classics, ...rest].sort(cmp);

  // A classic that isn't found upstream or wasn't reached is no reason to call the answer partial; a missing general pick is.
  const complete = errors.length === 0 && res.skipped === 0 && need.every((id) => pool.has(id));
  if (drinks.length === 0 && !complete) return errorResponseFor(errors, new CocktailDbError("timeout", "deadline"));
  return ok({ version: CONTRACT_VERSION, drinks: drinks.slice(0, MAX_CANDIDATES) } satisfies CandidatesResponse, complete ? CACHE.candidates : CACHE.partial);
}

// ---------- handler ----------
export function createHandler(overrides: Partial<DrinksDeps> = {}) {
  return async (req: Request): Promise<Response> => {
    const d = { ...realDeps(), ...overrides };
    if (req.method !== "GET") return fail("method_not_allowed", "Use GET.", { allow: "GET" });
    const url = new URL(req.url);
    const route = /^\/api\/drinks\/([a-z]+)\/?$/.exec(url.pathname)?.[1];
    if (route !== "picks" && route !== "lookup" && route !== "candidates") return fail("not_found", "Not found.");

    // Validate input before any cache or upstream work.
    let id = "";
    let names: string[] = [];
    if (route === "lookup") {
      const q = LookupQuery.safeParse(Object.fromEntries(url.searchParams));
      if (!q.success || [...url.searchParams.keys()].length !== 1) return fail("bad_request", "That drink id isn't valid.");
      id = q.data.id;
    } else if (route === "candidates") {
      const raw = candidatesQueryFrom(url.searchParams) as Record<string, string[]>;
      if (raw["i"]) raw["i"] = raw["i"].flatMap((v) => v.split(",")).filter((v) => v.trim() !== ""); // ?i=a,b,c and ?i=a&i=b both work
      const q = CandidatesQuery.safeParse(raw);
      if (!q.success) return fail("bad_request", "Send 1 to 12 ingredient names in i.");
      names = normaliseIngredients(q.data.i);
    }

    try {
      const client = createCocktailDbClient({
        apiKey: d.env["COCKTAILDB_API_KEY"],
        ...(d.fetchImpl ? { fetchImpl: d.fetchImpl } : {}),
        sleep: d.sleep,
        deadlineMs: Math.min(8_000, d.deadlineMs),
      });
      const ctx: Ctx = { client, store: d.store(), premium: client.premium, now: d.now(), dl: makeDeadline(d.deadlineMs), dlFirst: makeDeadline(Math.floor(d.deadlineMs * 0.6)) };
      if (route === "picks") return await picks(ctx);
      if (route === "lookup") return await lookup(ctx, id);
      return await candidates(ctx, names);
    } catch (e) {
      return upstreamFailure(e);
    }
  };
}

export default createHandler();
