// Example 3: the pattern every upstream call in our functions follows:
// rounded cache key, Blobs-like cache with TTL, timeout, limited retries, Zod validation,
// and a graceful "no data" result instead of an error page.
// Source notes: ../docs/open-meteo-terms-caching-units.md, ../../netlify-engineer/docs/netlify-blobs.md
// Run: node 03-cached-fetch-with-timeout.ts   (fetch is stubbed; no network)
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

export const cacheKey = (lat: number, lon: number, now: Date) =>
  `wx:${lat.toFixed(2)}:${lon.toFixed(2)}:${now.toISOString().slice(0, 13)}`; // UTC hour

const Current = z.object({ current: z.object({ apparent_temperature: z.number(), weather_code: z.number() }) });
type Current = z.infer<typeof Current>;

export async function getWeather(lat: number, lon: number, deps: { store: Store; fetch: typeof fetch; now: Date }): Promise<Current | null> {
  const key = cacheKey(lat, lon, deps.now);
  const cached = await deps.store.get(key, { type: "json" });
  if (cached) return cached as Current;

  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(2)}&longitude=${lon.toFixed(2)}&current=apparent_temperature,weather_code&timezone=auto`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await deps.fetch(url, { signal: AbortSignal.timeout(8000), headers: { Accept: "application/json", "User-Agent": "PocketBartender/1.0" } });
      if (res.status === 429 || res.status >= 500) { await new Promise(r => setTimeout(r, 50 * 2 ** attempt)); continue; }
      if (!res.ok) return null;                                   // 4xx: never retry
      const parsed = Current.safeParse(await res.json());
      if (!parsed.success) return null;                           // schema drift: degrade, don't crash
      await deps.store.setJSON(key, parsed.data, { metadata: { fetchedAt: deps.now.toISOString() } });
      return parsed.data;
    } catch { /* network error or timeout: retry */ }
  }
  return null;                                                    // app works without weather
}

// --- prove it ---
const fixture = readFileSync(new URL("./fixtures/forecast-miami.json", import.meta.url), "utf8");
let calls = 0;
const okFetch = (async () => { calls++; return new Response(fixture, { status: 200 }); }) as typeof fetch;
const store = memoryStore();
const now = new Date("2026-11-28T17:05:00Z");

const a = await getWeather(25.7745, -80.1937, { store, fetch: okFetch, now });
const b = await getWeather(25.7712, -80.1901, { store, fetch: okFetch, now }); // same rounded cell, same hour
assert.equal(a?.current.apparent_temperature, 21.4);
assert.deepEqual(a, b);
assert.equal(calls, 1, "second call served from cache");

let flaky = 0;
const flakyFetch = (async () => { flaky++; return flaky < 2 ? new Response("busy", { status: 503 }) : new Response(fixture, { status: 200 }); }) as typeof fetch;
assert.ok(await getWeather(40.71, -74.0, { store: memoryStore(), fetch: flakyFetch, now }));
assert.equal(flaky, 2, "retried once after 503");

let bad = 0;
const badFetch = (async () => { bad++; return new Response('{"error":true,"reason":"bad"}', { status: 400 }); }) as typeof fetch;
assert.equal(await getWeather(1, 1, { store: memoryStore(), fetch: badFetch, now }), null);
assert.equal(bad, 1, "4xx is not retried");

console.log("PASS 03-cached-fetch-with-timeout: key", cacheKey(25.7745, -80.1937, now));
