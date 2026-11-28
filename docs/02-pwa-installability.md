# 02 · Making Pocket Bartender installable (iPhone + Android), and when to go native

> Researched 2026-11-28. **(inference)** marks our own recommendations.

## 1. Minimum installability checklist

From MDN "Making PWAs installable" and web.dev "What does it take to be installable?":

| Requirement | Detail | Who requires it |
|---|---|---|
| HTTPS | Or `localhost` / `127.0.0.1` in dev. Netlify serves HTTPS by default. | All |
| Web app manifest linked from every page | `<link rel="manifest" href="/manifest.webmanifest">`, served as `application/manifest+json` | All (Chromium checks members below) |
| `name` or `short_name` | | Chromium |
| `icons` with **192 px and 512 px** | Add a `"purpose": "maskable"` variant so Android doesn't letterbox it **(inference, standard practice)** | Chromium |
| `start_url` | e.g. `"/?source=pwa"` | Chromium |
| `display` (or `display_override`) | one of `fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay` | Chromium |
| `prefer_related_applications` | absent or `false` | Chromium |
| Not already installed | | Chrome prompt |
| Engagement heuristics | user clicked/tapped at least once **and** spent ≥ 30 s on the page (any time) | Chrome's `beforeinstallprompt` |
| Service worker | **Not required** for installability per MDN; Chrome dropped the fetch-handler requirement for menu install (mobile v108, desktop v112). We still ship one for offline use. | — |

Recommended manifest **(inference, based on MDN member list)**:

```json
{
  "id": "/",
  "name": "Pocket Bartender",
  "short_name": "Bartender",
  "description": "Snap what you have, get the perfect drink.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "orientation": "portrait",
  "background_color": "#121212",
  "theme_color": "#121212",
  "categories": ["food", "lifestyle"],
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screens/home.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow" }
  ],
  "shortcuts": [
    { "name": "Snap my bar", "url": "/snap?mode=bar" },
    { "name": "Mocktails", "url": "/?alc=none" }
  ]
}
```

Also in `<head>` for iOS **(inference, long-standing Safari practice)**: `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`, `<meta name="theme-color" content="#121212">`, and `viewport-fit=cover` with CSS `env(safe-area-inset-*)` padding so content clears the notch and home indicator.

Netlify: add a `_headers` rule so the manifest has the right MIME type and the service worker is never cached long (see `03-architecture-netlify.md`).

## 2. Platform behaviour

### Android (Chrome, Samsung Internet, Edge)

* Chrome on devices with Google Mobile Services and Samsung Internet install PWAs as **WebAPKs** (a real app entry); other browsers add a browser-badged shortcut (MDN).
* Chrome fires **`beforeinstallprompt`** when criteria are met. Pattern: `preventDefault()`, keep the event, show our own "Install" button, call `event.prompt()` on click (MDN). Hide the button after `appinstalled`.
* Firefox "does not support installing PWAs using a manifest file" (MDN) — users get a home-screen shortcut via the browser menu.

### iPhone / iPad (iOS, iPadOS)

* **No `beforeinstallprompt`** ("This is not supported on iOS", MDN). We must show **instructions**: *Share ▸ Add to Home Screen*.
* iOS 16.3 and earlier: install only from Safari. **iOS 16.4+**: from the Share menu in Safari, Chrome, Edge, Firefox and Orion (MDN).
* iOS 16.4 added **Web Push and badges for Home Screen web apps** — only once the user has added the app to the Home Screen and granted permission (WebKit blog). Not needed for MVP.
* Storage: a Home Screen web app gets the same quota as Safari and is much less likely to have its data evicted than a site visited in the browser (MobiLoud summary of WebKit policy). Keep "My bar" small and also allow export/share **(inference)**.
* Detect standalone mode: `matchMedia('(display-mode: standalone)').matches || navigator.standalone` to hide the install hint once installed **(inference)**.

### Camera on both platforms

The simplest robust capture is a file input **(inference, standard HTML)**:

```html
<label class="btn">Snap my bar
  <input type="file" accept="image/*" capture="environment" hidden>
</label>
```

It opens the rear camera on Android and iOS and falls back to the photo library; no permission prompt to manage. Use `getUserMedia` only if we later want a live viewfinder. Always offer manual ingredient entry as an accessible alternative.

## 3. Service worker plan

From MDN "Offline and background operation": the SW intercepts `fetch`; typical strategies are **cache-first** (with network fallback and a default fallback) and **network-first** (fallback to cache offline). Browsers stop idle workers (Chrome: idle 30 s, or `waitUntil()` promise > 5 min), so never do long work in the SW.

| Request | Strategy **(inference)** |
|---|---|
| App shell (HTML, JS, CSS, icons) | Precache at install with a versioned cache name; activate new version on next launch, show "Update available" toast |
| `www.thecocktaildb.com/images/...` | Cache-first / stale-while-revalidate, capped (e.g. 200 entries) |
| `/api/drinks/*` (our CocktailDB proxy) | Network-first, fall back to last cached response → recipes viewed before work offline |
| `/api/vision`, `/api/agent/*`, `/api/console/*`, `/api/auth/*` | **Never cache** (`fetch` passthrough) |
| Navigation when offline | Offline page that still shows favourites and "My bar" |

Tooling: hand-written SW is fine for this size; Workbox is the common library if the team prefers **(inference)**. Background Sync / Periodic Sync are not needed (and are Chromium-only / permission-gated).

## 4. When would we need a native wrapper (Capacitor) instead?

Capacitor "is a cross-platform native runtime" that wraps a web app into iOS/Android projects (`npm i @capacitor/core @capacitor/cli`, `npx cap init`, `npx cap add ios|android`, `npx cap sync`, then build in Xcode / Android Studio) and exposes native SDKs through plugins.

| Need | PWA OK? | Native wrapper? |
|---|---|---|
| Camera photo, offline recipes, home-screen icon | ✅ | not needed |
| Install from the **App Store / Play Store** (discoverability, "real app" trust) | ❌ (iOS) / partially (Android via a Trusted Web Activity wrapper) | ✅ |
| Push notifications for iPhone users who **haven't** added to Home Screen | ❌ | ✅ |
| In-app purchases / subscriptions through Apple/Google | ❌ | ✅ |
| Deep OS integration (widgets, Siri/Shortcuts, HealthKit, background tasks) | ❌ | ✅ |
| Fast iteration, no store review, one codebase | ✅ | slower |

**Recommendation (inference):** ship as a PWA. Revisit Capacitor only if store presence or iOS push for non-installed users becomes a requirement. If we do:

* TheCocktailDB requires a **production/premium key for app-store releases** (see `01-…md`).
* Apple reviews thin web wrappers strictly; the app must offer real app-like value (offline, camera flow) **(general App Store knowledge, verify against current App Review Guidelines at the time)**.
* Keep all secrets on Netlify Functions — the native shell calls the same `/api/*` endpoints with an absolute URL; nothing secret ships in the app bundle.

## 5. Installability test matrix (see `05-testing-and-accessibility.md`)

Chrome DevTools ▸ Application ▸ Manifest shows an **Installability** section with errors. Lighthouse 12 (Chrome 126) **removed the PWA category**, so we verify installability in DevTools and on real devices: Pixel/Chrome, Samsung Internet, iPhone Safari (iOS 17+ and latest), iPhone Chrome (iOS 16.4+).

## Sources

* MDN, Making PWAs installable — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
* MDN, Web application manifest — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
* MDN, Offline and background operation — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Offline_and_background_operation
* web.dev, Install criteria — https://web.dev/articles/install-criteria
* Chrome, Revisiting installability criteria (fetch handler) — https://developer.chrome.com/blog/update-install-criteria (as summarised by https://openpwa.net/reference/performance/lighthouse/)
* Chrome DevTools, Debug PWAs — https://developer.chrome.com/docs/devtools/progressive-web-apps
* WebKit, Web Push for Web Apps on iOS and iPadOS — https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
* MobiLoud, PWAs on iOS (2026) — https://www.mobiloud.com/blog/progressive-web-apps-ios/
* Capacitor docs — https://capacitorjs.com/docs , https://capacitorjs.com/docs/getting-started , https://capacitorjs.com/docs/ios
