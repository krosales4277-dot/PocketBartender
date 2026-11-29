// TheCocktailDB pictures: cache first. Pure of globals so it can be unit-tested with a fake CacheStorage.
// A cache problem (full disk, private mode, a quota error) must never break the picture itself.
import { IMAGE_CAP } from "./routing";

/** v2: v1 held opaque (no-cors) answers, which a crossorigin="anonymous" picture cannot use. */
export const IMAGE_CACHE = "pb-images-v2";

/** Drop the oldest entries (cache keys are in insertion order) so a cache never grows past `max`. */
export async function trim(cache: Pick<Cache, "keys" | "delete">, max: number): Promise<void> {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

/**
 * Pictures are requested with crossorigin="anonymous" (TheCocktailDB sends Access-Control-Allow-Origin: *),
 * so a good answer is a readable `ok` response and only that is kept. Failures to read or write the cache are ignored.
 */
export async function imageCacheFirst(request: Request, caches: Pick<CacheStorage, "open">, fetcher: typeof fetch = fetch, cap = IMAGE_CAP): Promise<Response> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(IMAGE_CACHE);
    const hit = await cache.match(request);
    if (hit) return hit;
  } catch { cache = null; }
  const res = await fetcher(request);
  if (cache && res.ok) {
    try { await cache.put(request, res.clone()); await trim(cache, cap); } catch { /* the picture still loads */ }
  }
  return res;
}
