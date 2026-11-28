---
name: pwa
description: "Make Pocket Bartender an installable, offline-capable PWA on iPhone and Android: manifest, icons, service worker caching, install UI, standalone mode, and when a native wrapper would be needed. Use when touching the manifest, service worker or install flow."
metadata:
  roster-id: S20
  owner: mobile-pwa-expert
---

# PWA

Background: `docs/02-pwa-installability.md`.

## Installable
- HTTPS; `<link rel="manifest" href="/manifest.webmanifest">` (MIME `application/manifest+json`).
- Manifest: `id`, `name`, `short_name`, `start_url: "/?source=pwa"`, `scope: "/"`, `display: "standalone"`, `theme_color`, `background_color`, icons **192 and 512** plus a 512 `purpose: "maskable"`; no `prefer_related_applications`.
- iOS head tags: `apple-touch-icon` (180), `theme-color`, `viewport-fit=cover` + `env(safe-area-inset-*)` padding.

## Install UI
- Android/Chromium: catch `beforeinstallprompt`, `preventDefault()`, show our Install button, call `prompt()` on tap, hide after `appinstalled`. Chrome needs a tap and ≥ 30 s on the page first.
- iOS has no prompt: show "Share ▸ Add to Home Screen" help (iOS 16.4+ works from Safari, Chrome, Edge, Firefox, Orion).
- Hide install help when `matchMedia('(display-mode: standalone)').matches || navigator.standalone`.

## Service worker
- Precache the app shell with a versioned cache; show "Update available" and activate on next launch.
- TheCocktailDB images: cache-first/stale-while-revalidate, max ~200 entries.
- `/api/drinks/*`: network-first, fall back to cache.
- Never cache `/api/vision`, `/api/weather`, `/api/console/*`, `/api/auth/*`.
- Offline page shows favourites and My bar. External article links aren't cached (D5).
- Keep SW work short: browsers stop idle workers (~30 s).

## Native wrapper?
Stay PWA. Capacitor only if we need store listing, iOS push for non-installed users, in-app purchase or deep OS features; that also needs TheCocktailDB's Premium key. Raise it with the lead, don't start it.
