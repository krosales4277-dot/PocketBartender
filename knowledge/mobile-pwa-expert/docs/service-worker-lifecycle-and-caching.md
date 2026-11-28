# Service worker: lifecycle and caching

Sources (read 2026-11-28):
* MDN, Using Service Workers — https://developer.mozilla.org/en-US/docs/Web/API/Service_Worker_API/Using_Service_Workers
* MDN, PWA Caching guide — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching
* MDN, Offline and background operation — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation

## Lifecycle
* Register with `navigator.serviceWorker.register('/sw.js', { scope: '/' })`; the URL is "relative to the origin". Service workers need HTTPS (localhost is allowed for development).
* `install` fires first; wrap precaching in `event.waitUntil(...)` — "the service worker will not install until the code inside waitUntil() has successfully occurred."
* Updates: "the new version is installed in the background, but not yet activated. It is only activated when there are no longer any pages loaded that are still using the old service worker." `skipWaiting()` activates immediately; `clients.claim()` takes control of open pages.
* Clean old caches in `activate`: then "no previous versions of the service worker are running" (Caching guide).
* Browsers stop idle workers: Chrome after 30 s idle, 30 s of synchronous JS, or a `waitUntil()` promise > 5 min (Offline guide).

## Strategies (Caching guide)
* **Cache first** for precached shell files: look in the cache, else network, then `cache.put(request, networkResponse.clone())`. "We must clone the response… Response objects are streamable, so may only be read once."
* **Cache first with refresh** ("stale while revalidate"): return the cached copy, refresh it from the network in the background. "Good choice when responsiveness is important, and freshness is somewhat important but not essential."
* **Network first**: try the network, fall back to the cache. For data where "a cached resource is better than nothing".
* "If we don't call respondWith() for a given request, then the request is sent to the network as if the service worker had not intercepted it."
* Storage can be evicted (browser-specific quotas); "in practice, eviction of cached data is a very rare event."

## Pocket Bartender mapping
| Request | Strategy |
|---|---|
| App shell (`/`, JS, CSS, icons) | precache + cache first, versioned cache name |
| TheCocktailDB images | cache first with refresh, capped |
| `/api/drinks/*` | network first |
| `/api/vision`, `/api/weather`, `/api/console/*` | not intercepted (never cached) |
