/// <reference lib="WebWorker" />
// Pocket Bartender service worker. Built to /sw.js by scripts/build-sw.mjs, which replaces
// __PRECACHE__ (the exact files in dist/) and __SW_VERSION__ (a hash of them).
// Strategy (skill: pwa): precache the app shell; cache-first for shell files; navigations get the
// cached shell when offline; GET /api/drinks/* is network-first with a cached fallback; TheCocktailDB pictures are cache-first (capped).
// /api/vision, /api/console/*, /auth/*, non-GET and every other cross-origin request are never intercepted or cached.
import { DRINKS_CAP, IMAGE_CAP, cacheableDrinksResponse, strategyFor } from "./routing";

declare const self: ServiceWorkerGlobalScope;
declare const __PRECACHE__: string[];
declare const __SW_VERSION__: string;

const CACHE = `pb-shell-${__SW_VERSION__}`;
const PRECACHE = new Set<string>(__PRECACHE__);

const DRINKS_CACHE = "pb-drinks-v1";
const IMAGE_CACHE = "pb-images-v1";
const KEEP = new Set([DRINKS_CACHE, IMAGE_CACHE]);

const OFFLINE_HTML = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Offline · Pocket Bartender</title><h1>You're offline</h1><p>Pocket Bartender couldn't load. Check your connection and try again.</p></html>`;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll([...PRECACHE])));
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) if (name.startsWith("pb-") && name !== CACHE && !KEEP.has(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

self.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") void self.skipWaiting();
});

async function fromCacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request, { ignoreSearch: true });
  return hit ?? fetch(request);
}

async function navigation(request: Request): Promise<Response> {
  try {
    const res = await fetch(request);
    if (res.ok || res.status === 404) return res;
    throw new Error(`status ${res.status}`);
  } catch {
    const cache = await caches.open(CACHE);
    const shell = await cache.match("/");
    return shell ?? new Response(OFFLINE_HTML, { status: 503, headers: { "content-type": "text/html; charset=utf-8" } });
  }
}

/** Drop the oldest entries (cache keys are in insertion order) so a cache never grows past `max`. */
async function trim(cache: Cache, max: number): Promise<void> {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}

async function drinksNetworkFirst(request: Request): Promise<Response> {
  const cache = await caches.open(DRINKS_CACHE);
  try {
    const res = await fetch(request);
    if (cacheableDrinksResponse(res.status)) { await cache.put(request, res.clone()); await trim(cache, DRINKS_CAP); }
    return res;
  } catch (err) {
    const hit = await cache.match(request);
    if (hit) return hit;
    throw err;
  }
}

async function imageCacheFirst(request: Request): Promise<Response> {
  const cache = await caches.open(IMAGE_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // <img> requests are no-cors, so a good picture arrives "opaque" (status 0); a visible error is not kept.
  if (res.type === "opaque" || res.ok) { await cache.put(request, res.clone()); await trim(cache, IMAGE_CAP); }
  return res;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  const strategy = strategyFor(url, event.request.method, event.request.mode, self.location.origin, PRECACHE);
  if (strategy === "precache") event.respondWith(fromCacheFirst(event.request));
  else if (strategy === "navigation") event.respondWith(navigation(event.request));
  else if (strategy === "drinks-api") event.respondWith(drinksNetworkFirst(event.request));
  else if (strategy === "image") event.respondWith(imageCacheFirst(event.request));
  // "passthrough": no respondWith, the browser handles it normally (never cached).
});
