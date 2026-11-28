// Pocket Bartender service worker (example). Strategies from MDN's PWA Caching guide:
// precache + cache first for the shell, network first for /api/drinks, and no interception
// for anything secret or per-request (/api/vision, /api/weather, /api/console).
const VERSION = "v1";
const SHELL_CACHE = `shell-${VERSION}`;
const DATA_CACHE = `data-${VERSION}`;
const SHELL = ["/", "/style.css", "/app.js"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL)));
});

self.addEventListener("activate", (event) => {
  // Safe to delete old versions here: no older worker is still running.
  event.waitUntil((async () => {
    const keep = new Set([SHELL_CACHE, DATA_CACHE]);
    for (const name of await caches.keys()) if (!keep.has(name)) await caches.delete(name);
    await self.clients.claim();
  })());
});

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const res = await fetch(request);
  if (res.ok) (await caches.open(SHELL_CACHE)).put(request, res.clone()); // clone: a body can be read once
  return res;
}

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (res.ok) (await caches.open(DATA_CACHE)).put(request, res.clone());
    return res;
  } catch {
    return (await caches.match(request)) ?? new Response(JSON.stringify({ error: { code: "offline", message: "You're offline." } }),
      { status: 503, headers: { "content-type": "application/json" } });
  }
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return; // let it through
  if (url.pathname.startsWith("/api/drinks/")) return event.respondWith(networkFirst(event.request));
  if (url.pathname.startsWith("/api/")) return;                                   // never cached
  if (event.request.mode === "navigate") return event.respondWith(cacheFirst(new Request("/")));
  if (SHELL.includes(url.pathname)) return event.respondWith(cacheFirst(event.request));
});
