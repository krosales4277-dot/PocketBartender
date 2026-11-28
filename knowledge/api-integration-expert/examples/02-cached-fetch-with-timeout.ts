// Example 2: the pattern every upstream call in our functions follows:
// stable cache key, Blobs-like cache with TTL, timeout, limited retries, Zod validation,
// and a graceful "no data" result instead of an error page.
// Source notes: ../docs/thecocktaildb-api.md, ../../netlify-engineer/docs/netlify-blobs.md
// Run: node 02-cached-fetch-with-timeout.ts   (fetch is stubbed; no network)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";

type Store = { get(k: string, o: { type: "json" }): Promise<any>; setJSON(k: string, v: unknown, o?: { metadata?: Record<string, unknown> }): Promise<unknown> };

/** In-memory stand-in with the same calls we use from @netlify/blobs getStore(). */
function memoryStore(): Store & { size: () => number } {
  const m = new Map<string, unknown>();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
    size: () => m.size,
  };
}

const RECIPE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // recipes: 7 days (rate-limits-and-cost-control skill)
export const cacheKey = (id: string) => `lookup:${id}`;

const Lookup = z.object({
  drinks: z.array(z.object({ idDrink: z.string(), strDrink: z.string() }).passthrough()).nullable(),
});
type Lookup = z.infer<typeof Lookup>;

export async function lookupDrink(id: string, deps: { store: Store; fetch: typeof fetch; now: Date; key?: string }): Promise<Lookup | null> {
  if (!/^\d{1,7}$/.test(id)) return null;                          // validate input before any call
  const cached = await deps.store.get(cacheKey(id), { type: "json" });
  if (cached && deps.now.getTime() - Date.parse(cached.fetchedAt) < RECIPE_TTL_MS) return cached.data as Lookup;

  const url = `https://www.thecocktaildb.com/api/json/v1/${deps.key ?? "1"}/lookup.php?i=${id}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await deps.fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" } });
      if (res.status === 429 || res.status >= 500) { await new Promise(r => setTimeout(r, 50 * 2 ** attempt)); continue; }
      if (!res.ok) return null;                                   // 4xx: never retry
      const parsed = Lookup.safeParse(await res.json());
      if (!parsed.success) return null;                           // schema drift: degrade, don't crash
      await deps.store.setJSON(cacheKey(id), { fetchedAt: deps.now.toISOString(), data: parsed.data });
      return parsed.data;
    } catch { /* network error or timeout: retry */ }
  }
  return null;                                                    // caller shows "couldn't load this recipe"
}

// --- prove it ---
const fixture = readFileSync(new URL("./fixtures/cocktaildb-lookup-11007.json", import.meta.url), "utf8");
let calls = 0;
const okFetch = (async () => { calls++; return new Response(fixture, { status: 200 }); }) as typeof fetch;
const store = memoryStore();
const now = new Date("2026-11-28T17:05:00Z");

const a = await lookupDrink("11007", { store, fetch: okFetch, now });
const b = await lookupDrink("11007", { store, fetch: okFetch, now: new Date("2026-12-01T09:00:00Z") });
assert.equal(a?.drinks?.[0].strDrink, "Margarita");
assert.deepEqual(a, b);
assert.equal(calls, 1, "second call within 7 days served from cache");
await lookupDrink("11007", { store, fetch: okFetch, now: new Date("2026-12-06T00:00:00Z") });
assert.equal(calls, 2, "stale after 7 days: fetched again");

let flaky = 0;
const flakyFetch = (async () => { flaky++; return flaky < 2 ? new Response("busy", { status: 503 }) : new Response(fixture, { status: 200 }); }) as typeof fetch;
assert.ok(await lookupDrink("11007", { store: memoryStore(), fetch: flakyFetch, now }));
assert.equal(flaky, 2, "retried once after 503");

let bad = 0;
const badFetch = (async () => { bad++; return new Response("not found", { status: 404 }); }) as typeof fetch;
assert.equal(await lookupDrink("11007", { store: memoryStore(), fetch: badFetch, now }), null);
assert.equal(bad, 1, "4xx is not retried");

const drift = (async () => new Response('{"drinks":"no data"}', { status: 200 })) as typeof fetch;
assert.equal(await lookupDrink("11007", { store: memoryStore(), fetch: drift, now }), null, "unexpected shape degrades to null");
assert.equal(await lookupDrink("../1", { store: memoryStore(), fetch: okFetch, now }), null, "bad id never reaches upstream");

console.log("PASS 02-cached-fetch-with-timeout: key", cacheKey("11007"));
