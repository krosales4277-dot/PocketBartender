# Installability on Android and iPhone

Sources (read 2026-11-28):
* MDN, Making PWAs installable — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
* web.dev, What does it take to be installable? — https://web.dev/articles/install-criteria
* Chrome, Revisiting installability criteria — https://developer.chrome.com/blog/update-install-criteria

## Requirements
* "For a PWA to be installable it must be served using the https protocol, or from a local development environment using localhost or 127.0.0.1" (MDN).
* Chromium manifest members (MDN, web.dev): `name` or `short_name`; `icons` with **192 px and 512 px**; `start_url`; `display` (or `display_override`) — one of `fullscreen`, `standalone`, `minimal-ui`, `window-controls-overlay`; `prefer_related_applications` absent or `false`.
* Chrome's prompt also needs: not already installed; "The user needs to have clicked or tapped on the page at least once"; "spent at least 30 seconds viewing the page, at any time" (web.dev).
* Service worker: "While not a requirement for a PWA to be installable, many PWAs use service workers to provide an offline experience" (MDN). Chrome dropped the fetch-handler requirement for menu installs (mobile v108, desktop v112).

## Android
* "Chrome on devices with Google Mobile Services (GMS), and Samsung Internet on Samsung devices install PWAs as WebAPKs. Other browsers add a browser-badged home-screen shortcut." (MDN)
* Custom in-app install button via `beforeinstallprompt` (see `install-prompt.md`).
* "Firefox does not support installing PWAs using a manifest file." (MDN)

## iPhone / iPad
* `beforeinstallprompt` "is not supported on iOS" (MDN). Show instructions instead: **Share ▸ Add to Home Screen**.
* "On iOS 16.3 and earlier, PWAs can only be installed with Safari." "On iOS 16.4 and later, PWAs can be installed from the Share menu in Safari, Chrome, Edge, Firefox, and Orion." (MDN)
* iOS 16.4 added Web Push and badges for Home Screen web apps only (WebKit blog: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
* Detect "already installed": `navigator.standalone === true` on iOS, or `matchMedia('(display-mode: standalone)')`.

## Checking
Lighthouse 12 (Chrome 126) removed its PWA category. Use Chrome DevTools ▸ Application ▸ Manifest: it shows an **Installability** section with errors (https://developer.chrome.com/docs/devtools/progressive-web-apps).
