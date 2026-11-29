// GET /api/drinks/* : picks, lookup, candidates. Public (D8 #4), cached in Blobs, Free-plan rate-limit rule 2.
// Data comes only from TheCocktailDB through _shared/cocktaildb.ts; this file never fills a gap in a recipe.
// Notes: knowledge/api-integration-expert/docs/thecocktaildb-api.md, docs/notes/classic-picks-ids.md.
import { getStore } from "@netlify/blobs";
import type { Config } from "@netlify/functions";
import { classicPicksFor } from "../../src/data/classic-picks";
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

async function candidates(c: Ctx, names: readonly string[]): Promise<Response> {
  const nowMs = c.now.getTime();
  const perName = new Map<string, Set<string>>(); // ingredient -> ids that list it
  const known = new Map<string, Recipe>(); // full records we already have (from name search)
  const errors: unknown[] = [];
  const toFetch: string[] = [];

  for (const name of names) {
    const cached = asIds(await readCache(c.store, tier(blobKeys.filterByIngredient(name), c.premium), TTL.filter, nowMs));
    if (cached) perName.set(name, new Set(cached));
    else toFetch.push(name);
  }

  // Upstream jobs, one request each. Free key: filter.php?i= returns a single row (verified), so we add
  // search.php?s= (drinks with the ingredient in the name). Premium: complete single filters + one multi filter.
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
  const multi = new Set<string>();
  if (c.premium && names.length >= 2) {
    jobs.push(async () => { for (const s of await c.client.filterByIngredients([...names])) multi.add(s.id); });
  }
  const res = await runPool(jobs, MAX_IN_FLIGHT, c.dlFirst);
  errors.push(...res.errors);

  for (const name of toFetch) {
    const f = found.get(name)!;
    perName.set(name, f.ids);
    for (const [id, r] of f.recipes) known.set(id, r);
    if (okParts.get(name) === parts) {
      await writeCache(c.store, tier(blobKeys.filterByIngredient(name), c.premium), [...f.ids], nowMs); // only complete results are cached
    }
  }
  // Records from name searches are full recipes: keep them for 7 days so lookup and picks reuse them.
  for (const [id, r] of known) await writeCache(c.store, tier(blobKeys.lookup(id), c.premium), r, nowMs);

  // Rank: ids listed by the most of the user's ingredients first (and by the Premium all-ingredients filter), then by id.
  const score = new Map<string, number>();
  for (const ids of perName.values()) for (const id of ids) score.set(id, (score.get(id) ?? 0) + 1);
  for (const id of multi) score.set(id, (score.get(id) ?? 0) + 100);
  const ranked = [...score.entries()].sort((a, b) => b[1] - a[1] || Number(a[0]) - Number(b[0])).slice(0, MAX_CANDIDATES).map(([id]) => id);

  const drinks: Recipe[] = [];
  const need: string[] = [];
  for (const id of ranked) {
    const have = known.get(id);
    if (have) drinks.push(have);
    else need.push(id);
  }
  const looked = await lookupMany(c, need);
  errors.push(...looked.errors);
  drinks.push(...looked.recipes);

  const complete = errors.length === 0 && res.skipped === 0 && looked.complete;
  if (drinks.length === 0 && !complete) return errorResponseFor(errors, new CocktailDbError("timeout", "deadline"));
  const order = new Map(ranked.map((id, i) => [id, i] as const));
  drinks.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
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
