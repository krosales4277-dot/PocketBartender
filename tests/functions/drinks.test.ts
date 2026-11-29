// /api/drinks/* function tests: recorded fixtures behind a fake TheCocktailDB, an in-memory Blobs store, no network.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { config as drinksConfig, createHandler, MAX_IN_FLIGHT, type CacheStore } from "../../netlify/functions/drinks.mts";
import { config as visionConfig } from "../../netlify/functions/vision.mts";
import { IBA_CLASSICS, classicPicksFor } from "../../src/data/classic-picks";
import { ENDPOINTS, rateLimitedFunctions } from "../../src/shared/contracts/endpoints";
import { ApiError } from "../../src/shared/contracts/errors";
import { CandidatesResponse, LookupResponse, MAX_CANDIDATES, PicksResponse } from "../../src/shared/contracts/drinks";

const fxText = (n: string) => readFileSync(new URL(`../fixtures/cocktaildb/${n}`, import.meta.url), "utf8");
const fxJson = (n: string) => JSON.parse(fxText(n)) as { drinks: Record<string, unknown>[] | null };
const NOW = new Date("2026-11-29T12:00:00Z");
const PICK_IDS = ["17197", "11410", "17200", "11462", "13971"]; // classicPicksFor(NOW), checked in the first test

// ---- fake upstream: serves recorded fixtures by URL ----
type Upstream = { calls: string[]; maxInFlight: number; fetch: typeof fetch };
function upstream(opts: {
  filter?: Record<string, string>; // ingredient -> fixture file
  search?: Record<string, string>;
  extraRows?: Record<string, Record<string, unknown>>; // lookup id -> row (overrides fixtures)
  filterIds?: Record<string, string[]>; // filter.php?i= value -> ids to list (synthetic summaries)
  hang?: (path: string) => boolean;
  fail?: (path: string) => Response | Error | undefined;
  delayMs?: number;
} = {}): Upstream {
  const rowsById = new Map<string, Record<string, unknown>>();
  for (const f of ["lookup-17197", "lookup-11410", "lookup-17200", "lookup-11462", "lookup-13971", "lookup-11006", "lookup-11007"]) {
    for (const r of fxJson(`${f}.json`).drinks ?? []) rowsById.set(String(r["idDrink"]), r);
  }
  for (const r of fxJson("search-margarita.json").drinks ?? []) rowsById.set(String(r["idDrink"]), r);
  for (const r of fxJson("search-gin.json").drinks ?? []) rowsById.set(String(r["idDrink"]), r);
  for (const [id, r] of Object.entries(opts.extraRows ?? {})) rowsById.set(id, r);
  const calls: string[] = [];
  const state = { inFlight: 0, maxInFlight: 0 };
  const f = async (input: RequestInfo | URL): Promise<Response> => {
    const u = new URL(String(input));
    const path = u.pathname.split("/").slice(-1)[0] + u.search; // e.g. lookup.php?i=11007
    calls.push(path);
    if (opts.hang?.(path)) return new Promise<Response>(() => {});
    const failure = opts.fail?.(path);
    if (failure instanceof Error) throw failure;
    if (failure) return failure;
    state.inFlight++;
    state.maxInFlight = Math.max(state.maxInFlight, state.inFlight);
    if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
    state.inFlight--;
    const json = (v: unknown) => new Response(JSON.stringify(v), { status: 200 });
    const p = u.searchParams;
    if (u.pathname.endsWith("lookup.php")) {
      const r = rowsById.get(p.get("i") ?? "");
      return json({ drinks: r ? [r] : null });
    }
    if (u.pathname.endsWith("filter.php")) {
      const ids = opts.filterIds?.[(p.get("i") ?? "").toLowerCase()];
      if (ids) return json({ drinks: ids.map((id) => ({ idDrink: id, strDrink: `Drink ${id}`, strDrinkThumb: "https://www.thecocktaildb.com/images/media/drink/x.jpg" })) });
      const file = opts.filter?.[(p.get("i") ?? "").toLowerCase()];
      return new Response(file ? fxText(file) : fxText("empty-filter.json"), { status: 200 });
    }
    if (u.pathname.endsWith("search.php")) {
      const file = opts.search?.[(p.get("s") ?? "").toLowerCase()];
      return new Response(file ? fxText(file) : fxText("empty-search.json"), { status: 200 });
    }
    if (u.pathname.endsWith("popular.php")) return new Response(fxText("popular-premium.DOC-DERIVED.json"), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  return { calls, get maxInFlight() { return state.maxInFlight; }, fetch: f as typeof fetch };
}

function memoryStore(): CacheStore & { map: Map<string, unknown> } {
  const map = new Map<string, unknown>();
  return { map, get: async (k) => map.get(k) ?? null, setJSON: async (k, v) => { map.set(k, JSON.parse(JSON.stringify(v))); } };
}

function setup(up: Upstream, o: { key?: string; now?: Date; store?: CacheStore; deadlineMs?: number } = {}) {
  const store = o.store ?? memoryStore();
  const h = createHandler({
    env: { COCKTAILDB_API_KEY: o.key },
    fetchImpl: up.fetch,
    store: () => store,
    now: () => o.now ?? NOW,
    sleep: async () => {},
    ...(o.deadlineMs ? { deadlineMs: o.deadlineMs } : {}),
  });
  return { call: (path: string, init?: RequestInit) => h(new Request(`https://site.example${path}`, init)), store };
}
const errCode = async (r: Response) => ApiError.parse(await r.json()).error.code;

describe("GET /api/drinks/picks", () => {
  it("free key: today's classic rotation, looked up by id, validated against the contract", async () => {
    expect(classicPicksFor(NOW)).toEqual(PICK_IDS);
    const up = upstream();
    const r = await setup(up).call("/api/drinks/picks");
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toMatch(/^public, max-age=\d+, stale-while-revalidate=\d+$/);
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    const b = PicksResponse.parse(await r.json());
    expect(b).toMatchObject({ version: 1, kind: "classic", day: "2026-11-29" });
    expect(b.drinks.map((d) => d.id)).toEqual(PICK_IDS);
    expect(b.drinks[0]?.source).toBe("https://www.thecocktaildb.com/drink/17197");
    expect(up.calls.every((c) => c.startsWith("lookup.php?i="))).toBe(true); // never a name search
  });

  it("caches the day's picks (free and premium keys never share an entry) and serves the second call from Blobs", async () => {
    const up = upstream();
    const s = setup(up);
    await s.call("/api/drinks/picks");
    const first = up.calls.length;
    expect([...(s.store as ReturnType<typeof memoryStore>).map.keys()]).toContain("picks:classic:2026-11-29:free");
    const again = await s.call("/api/drinks/picks");
    expect(up.calls.length).toBe(first);
    expect(PicksResponse.parse(await again.json()).drinks).toHaveLength(5);
  });

  it("Premium key: popular.php (doc-derived fixture), then a lookup per id", async () => {
    const up = upstream();
    const s = setup(up, { key: "premium-test-key" });
    const b = PicksResponse.parse(await (await s.call("/api/drinks/picks")).json());
    expect(b.kind).toBe("popular");
    expect(b.drinks.map((d) => d.id)).toEqual(["11007", "11118"]);
    expect(up.calls[0]).toBe("popular.php");
    expect([...(s.store as ReturnType<typeof memoryStore>).map.keys()]).toContain("picks:popular:2026-11-29:premium");
    expect(JSON.stringify(b)).not.toContain("premium-test-key");
  });

  it("Premium list unavailable: falls back to the classic rotation", async () => {
    const up = upstream({ fail: (p) => (p.startsWith("popular.php") ? new Response("", { status: 403 }) : undefined) });
    const b = PicksResponse.parse(await (await setup(up, { key: "premium-test-key" }).call("/api/drinks/picks")).json());
    expect(b.kind).toBe("classic");
    expect(b.drinks).toHaveLength(5);
  });

  it("skips a row that fails the contract instead of failing the response, and does not cache the partial list", async () => {
    const bad = { ...(fxJson("lookup-11410.json").drinks?.[0] as Record<string, unknown>), strInstructions: "x".repeat(4500) }; // client accepts 5000, the contract 4000
    const up = upstream({ extraRows: { "11410": bad } });
    const s = setup(up);
    const b = PicksResponse.parse(await (await s.call("/api/drinks/picks")).json());
    expect(b.drinks.map((d) => d.id)).toEqual(["17197", "17200", "11462", "13971"]);
    expect([...(s.store as ReturnType<typeof memoryStore>).map.keys()].some((k) => k.startsWith("picks:"))).toBe(false);
  });

  it("upstream down: 502 with the error shape; every lookup timing out: 504", async () => {
    const down = await setup(upstream({ fail: () => new TypeError("fetch failed") })).call("/api/drinks/picks");
    expect(down.status).toBe(502);
    expect(await errCode(down)).toBe("upstream_unavailable");
    expect(down.headers.get("cache-control")).toBe("no-store");
    const slow = await setup(upstream({ fail: () => new DOMException("t", "TimeoutError") })).call("/api/drinks/picks");
    expect(slow.status).toBe(504);
    expect(await errCode(slow)).toBe("upstream_timeout");
  });
});

describe("GET /api/drinks/lookup", () => {
  it("returns the recipe, caches it for 7 days (free/premium keyed) and refetches after that", async () => {
    const up = upstream();
    const day0 = setup(up, { now: NOW });
    const r = await day0.call("/api/drinks/lookup?id=11007");
    expect(r.status).toBe(200);
    expect(LookupResponse.parse(await r.json()).drink.name).toBe("Margarita");
    expect([...(day0.store as ReturnType<typeof memoryStore>).map.keys()]).toEqual(["lookup:11007:free"]);
    await day0.call("/api/drinks/lookup?id=11007");
    expect(up.calls).toHaveLength(1);
    const later = setup(up, { now: new Date(NOW.getTime() + 8 * 86_400_000), store: day0.store });
    await later.call("/api/drinks/lookup?id=11007");
    expect(up.calls).toHaveLength(2);
  });

  it.each(["", "?id=", "?id=abc", "?id=1;drop", "?id=11007&x=1", "?id=11007&id=11006", "?id=12345678901"])("bad id %j is a 400 and never reaches upstream", async (q) => {
    const up = upstream();
    const r = await setup(up).call(`/api/drinks/lookup${q}`);
    expect(r.status).toBe(400);
    expect(await errCode(r)).toBe("bad_request");
    expect(up.calls).toHaveLength(0);
  });

  it("unknown id is 404 not_found, never an empty recipe", async () => {
    const r = await setup(upstream()).call("/api/drinks/lookup?id=99999999");
    expect(r.status).toBe(404);
    expect(await errCode(r)).toBe("not_found");
  });

  it("a poisoned cache entry is ignored and replaced", async () => {
    const store = memoryStore();
    store.map.set("lookup:11007:free", { at: NOW.getTime(), data: { id: "11007", name: "" } });
    const r = await setup(upstream(), { store }).call("/api/drinks/lookup?id=11007");
    expect(LookupResponse.parse(await r.json()).drink.name).toBe("Margarita");
  });
});

describe("GET /api/drinks/candidates", () => {
  const free = { filter: { gin: "filter-gin.json", lime: "filter-lime.json" }, search: { gin: "search-gin.json" } };

  it("free key: combines filter.php and search.php, looks up the rest, caps at MAX_CANDIDATES, at most 4 calls in flight", async () => {
    const up = upstream({ ...free, delayMs: 5 });
    const r = await setup(up).call("/api/drinks/candidates?i=gin,lime");
    expect(r.status).toBe(200);
    const b = CandidatesResponse.parse(await r.json());
    expect(b.drinks.length).toBeGreaterThan(0);
    expect(b.drinks.length).toBeLessThanOrEqual(MAX_CANDIDATES);
    expect(new Set(b.drinks.map((d) => d.id)).size).toBe(b.drinks.length);
    expect(up.calls).toEqual(expect.arrayContaining(["filter.php?i=gin", "filter.php?i=lime", "search.php?s=gin", "search.php?s=lime"]));
    expect(up.maxInFlight).toBeLessThanOrEqual(MAX_IN_FLIGHT);
  });

  it("repeated and comma-separated i give the same answer; the second request is served from Blobs", async () => {
    const up = upstream(free);
    const s = setup(up);
    const a = await (await s.call("/api/drinks/candidates?i=lime&i=Gin")).text();
    const calls = up.calls.length;
    const b = await (await s.call("/api/drinks/candidates?i=gin,lime")).text();
    expect(b).toBe(a);
    expect(up.calls.filter((c) => c.startsWith("filter.php") || c.startsWith("search.php"))).toHaveLength(calls - up.calls.slice(0, calls).filter((c) => c.startsWith("lookup")).length);
    expect(up.calls.slice(calls).filter((c) => c.startsWith("filter.php") || c.startsWith("search.php"))).toEqual([]);
    const keys = [...(s.store as ReturnType<typeof memoryStore>).map.keys()];
    expect(keys).toEqual(expect.arrayContaining(["filter:i:gin:free", "filter:i:lime:free"]));
  });

  it("Premium key: one multi-ingredient filter, drinks listing every ingredient rank first", async () => {
    const up = upstream({ filter: { gin: "filter-gin.json", lime: "filter-lime.json", "gin,lime": "popular-premium.DOC-DERIVED.json" } });
    const b = CandidatesResponse.parse(await (await setup(up, { key: "premium-test-key" }).call("/api/drinks/candidates?i=gin&i=lime")).json());
    expect(up.calls.some((c) => c.startsWith("search.php"))).toBe(false);
    expect(up.calls).toContain("filter.php?i=gin%2Clime");
    expect(b.drinks.slice(0, 2).map((d) => d.id)).toEqual(["11007", "11118"]);
  });

  it.each(["", "?i=", "?i=a&x=1", "?i=%3Cscript%3E", `?i=${Array.from({ length: 13 }, (_, i) => `x${i}`).join(",")}`, `?i=${"a".repeat(61)}`])("bad query %j is a 400", async (q) => {
    const up = upstream();
    const r = await setup(up).call(`/api/drinks/candidates${q}`);
    expect(r.status).toBe(400);
    expect(await errCode(r)).toBe("bad_request");
    expect(up.calls).toHaveLength(0);
  });

  it("deadline: a hanging search still returns the filter results as a partial answer with a short cache", async () => {
    const up = upstream({ filter: { gin: "popular-premium.DOC-DERIVED.json" }, search: free.search, hang: (p) => p.startsWith("search.php") });
    const t0 = Date.now();
    const r = await setup(up, { deadlineMs: 300 }).call("/api/drinks/candidates?i=gin");
    expect(Date.now() - t0).toBeLessThan(3000);
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("public, max-age=30");
    const b = CandidatesResponse.parse(await r.json());
    expect(b.drinks.map((d) => d.id)).toEqual(["11007", "11118"]);
  });

  it("deadline with nothing back is a 504, not an empty success", async () => {
    const r = await setup(upstream({ hang: () => true }), { deadlineMs: 200 }).call("/api/drinks/candidates?i=gin");
    expect(r.status).toBe(504);
    expect(await errCode(r)).toBe("upstream_timeout");
  });

  it("upstream down is 502", async () => {
    const r = await setup(upstream({ fail: () => new Response("", { status: 400 }) })).call("/api/drinks/candidates?i=gin");
    expect(r.status).toBe(502);
  });

  it("nothing matches: 200 with an empty list (not an error, not an invented drink)", async () => {
    const r = await setup(upstream()).call("/api/drinks/candidates?i=unobtainium");
    expect(r.status).toBe(200);
    expect(CandidatesResponse.parse(await r.json()).drinks).toEqual([]);
  });
});

// Synthetic upstream rows built from the recorded Daiquiri record: only id, name and ingredients change.
const baseRow = fxJson("lookup-11006.json").drinks![0]!;
function row(id: string, ingredients: string[], over: Record<string, unknown> = {}): Record<string, unknown> {
  const r: Record<string, unknown> = { ...baseRow, idDrink: id, strDrink: `Drink ${id}`, strIBA: null, strTags: null, ...over };
  for (let i = 1; i <= 15; i++) { r[`strIngredient${i}`] = ingredients[i - 1] ?? null; r[`strMeasure${i}`] = ingredients[i - 1] ? "1 oz " : null; }
  return r;
}
const ids = (r: { drinks: { id: string }[] }) => r.drinks.map((d) => d.id);
const decoded = (calls: string[]) => calls.map((c) => decodeURIComponent(c.replace(/\+/g, " ")));

describe("GET /api/drinks/candidates: classics, slots, ordering, expansion", () => {
  it("merges IBA classics (cached lookups) that list one of the user's ingredients, and drops those that don't", async () => {
    const up = upstream();
    const s = setup(up);
    for (const id of ["17197", "11006"]) await s.call(`/api/drinks/lookup?id=${id}`); // French 75 (gin), Daiquiri (rum): warm the 7-day cache
    const b = CandidatesResponse.parse(await (await s.call("/api/drinks/candidates?i=gin")).json());
    expect(ids(b)).toContain("17197");
    expect(ids(b)).not.toContain("11006");
  });

  it("caps cold classic lookups at 8 per request", async () => {
    const up = upstream();
    await setup(up).call("/api/drinks/candidates?i=gin");
    expect(up.calls.filter((c) => c.startsWith("lookup.php"))).toHaveLength(8);
  });

  it("cold classics get cached, so the next request looks up the next 8", async () => {
    const extraRows: Record<string, Record<string, unknown>> = {}; // the first 16 classics, none of them with gin
    for (const c of IBA_CLASSICS.slice(0, 16)) extraRows[c.id] = row(c.id, ["Vodka"]);
    const up = upstream({ extraRows });
    const s = setup(up);
    await s.call("/api/drinks/candidates?i=gin");
    const first = new Set(up.calls.filter((c) => c.startsWith("lookup.php")));
    up.calls.length = 0;
    await s.call("/api/drinks/candidates?i=gin");
    const second = up.calls.filter((c) => c.startsWith("lookup.php"));
    expect(second).toHaveLength(8);
    expect(second.some((c) => first.has(c))).toBe(false);
  });

  it("keeps up to 10 of the 25 slots for classics even when 30 other drinks list the ingredient", async () => {
    const classicIds = ["11014", "15941", "11034", "17180", "17195", "17184", "11102", "11113", "17251", "17210", "11202", "17185"];
    const general = Array.from({ length: 30 }, (_, i) => String(900001 + i));
    const extraRows: Record<string, Record<string, unknown>> = {};
    for (const id of classicIds) extraRows[id] = row(id, ["Gin", "Lime juice", "Sugar", "Water", "Ice"]);
    for (const id of general) extraRows[id] = row(id, ["Gin"]);
    const up = upstream({ extraRows, filterIds: { gin: general } });
    const s = setup(up);
    for (const id of classicIds) await s.call(`/api/drinks/lookup?id=${id}`);
    const b = CandidatesResponse.parse(await (await s.call("/api/drinks/candidates?i=gin")).json());
    expect(b.drinks).toHaveLength(MAX_CANDIDATES);
    const classicSet = new Set(IBA_CLASSICS.map((c) => c.id)); // a recorded classic (Gin Fizz) can join from the cold lookups
    expect(b.drinks.filter((d) => classicSet.has(d.id))).toHaveLength(10);
    expect(b.drinks.filter((d) => general.includes(d.id))).toHaveLength(15);
  });

  it("ties go to the drink with fewer ingredients, then the lower id", async () => {
    const extraRows = {
      "900001": row("900001", ["Gin", "Lime juice", "Sugar", "Water"]),
      "900002": row("900002", ["Gin", "Lime juice"]),
      "900003": row("900003", ["Gin", "Sugar"]),
    };
    const up = upstream({ extraRows, filterIds: { gin: ["900001", "900002", "900003"] } });
    const b = CandidatesResponse.parse(await (await setup(up).call("/api/drinks/candidates?i=gin")).json());
    expect(ids(b).filter((id) => id.startsWith("9000"))).toEqual(["900002", "900003", "900001"]);
  });

  it("expands the bar with expandBar: lime also queries lime juice, and the user's own name is queried first", async () => {
    const up = upstream();
    await setup(up).call("/api/drinks/candidates?i=lime");
    const c = decoded(up.calls);
    expect(c).toEqual(expect.arrayContaining(["filter.php?i=lime", "filter.php?i=lime juice", "search.php?s=lime juice"]));
    expect(c.indexOf("filter.php?i=lime")).toBeLessThan(c.indexOf("filter.php?i=lime juice"));
  });

  it("a drink found only through an implied name ranks like the user's own ingredient", async () => {
    const extraRows = { "900010": row("900010", ["Vodka", "Lime juice"]) };
    const up = upstream({ extraRows, filterIds: { "lime juice": ["900010"] } });
    const b = CandidatesResponse.parse(await (await setup(up).call("/api/drinks/candidates?i=lime")).json());
    expect(ids(b)).toContain("900010");
  });

  it("Premium: multi-ingredient filters only as pairs (top spirit + each other), never the whole list", async () => {
    const up = upstream();
    await setup(up, { key: "premium-test-key" }).call("/api/drinks/candidates?i=lime&i=gin&i=mint&i=sugar");
    const multi = decoded(up.calls).filter((c) => c.startsWith("filter.php?i=") && c.includes(","));
    expect(multi.length).toBeGreaterThanOrEqual(3);
    expect(multi.every((c) => c.split(",").length === 2 && c.startsWith("filter.php?i=gin,"))).toBe(true);
  });
});

describe("routing and config", () => {
  it("only GET on known paths", async () => {
    const s = setup(upstream());
    expect((await s.call("/api/drinks/picks", { method: "POST" })).status).toBe(405);
    expect((await s.call("/api/drinks/nope")).status).toBe(404);
    expect((await s.call("/api/drinks/")).status).toBe(404);
  });

  it("config.path, method and rateLimit match the endpoint registry", () => {
    const eps = ENDPOINTS.filter((e) => e.fn === "drinks");
    expect(eps.length).toBeGreaterThan(0);
    expect(drinksConfig.path).toBe("/api/drinks/*");
    for (const e of eps) {
      expect(e.path.startsWith("/api/drinks/")).toBe(true);
      expect(drinksConfig.method).toEqual([e.method]);
      expect(e.guard).toBe("none");
      expect(Boolean(drinksConfig.rateLimit)).toBe(e.rateLimitRule);
    }
    expect(drinksConfig.rateLimit).toMatchObject({ aggregateBy: ["ip", "domain"], windowSize: 60 });
    const v = ENDPOINTS.find((e) => e.fn === "vision");
    expect(visionConfig.path).toBe(v?.path);
    expect(visionConfig.method).toEqual([v?.method]);
    expect(Boolean(visionConfig.rateLimit)).toBe(v?.rateLimitRule);
  });

  it("exactly two functions carry a rate-limit rule (Free plan), and they are the registry's", () => {
    const dir = new URL("../../netlify/functions/", import.meta.url).pathname;
    const files: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else files.push(p); } };
    walk(dir);
    const withRule = files.filter((f) => /\.(mts|ts)$/.test(f)).filter((f) => /\brateLimit\b/.test(readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*\/\//.test(l)).join("\n")));
    expect(withRule.map((f) => f.split("/").pop()?.replace(/\.mts$/, "")).sort()).toEqual(["drinks", "vision"]);
    expect(rateLimitedFunctions()).toEqual(["drinks", "vision"]);
  });
});

describe("no leaks", () => {
  it("never logs or returns the API key, and errors carry only code and message", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await setup(upstream({ fail: () => new Response("", { status: 500 }) }), { key: "SECRETKEY-123456" }).call("/api/drinks/lookup?id=11007");
    const text = await r.text();
    expect(text).not.toContain("SECRETKEY");
    expect(JSON.stringify(spy.mock.calls)).not.toContain("SECRETKEY");
    expect(Object.keys(JSON.parse(text).error).sort()).toEqual(["code", "message"]);
    spy.mockRestore();
  });
});
