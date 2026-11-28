# Web app manifest

Sources (read 2026-11-28): MDN Web application manifest — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest ; MDN Making PWAs installable (required members).

* File: JSON, conventionally `manifest.webmanifest`; MIME `application/manifest+json` (`.json` with `application/json` also works).
* Link from every page: `<link rel="manifest" href="/manifest.webmanifest" />` (add `crossorigin="use-credentials"` only if the manifest needs cookies).
* Members listed by MDN: `background_color`, `categories`, `description`, `display`, `display_override`, `file_handlers`, `icons`, `id`, `launch_handler`, `name`, `note_taking`, `orientation`, `prefer_related_applications`, `protocol_handlers`, `related_applications`, `scope`, `scope_extensions`, `screenshots`, `serviceworker`, `share_target`, `short_name`, `shortcuts`, `start_url`, `theme_color`.
* MDN example:
```json
{ "short_name": "MDN", "name": "MDN Web Docs",
  "icons": [ { "src": "/favicon-192x192.png", "sizes": "192x192", "type": "image/png" },
             { "src": "/favicon-512x512.png", "sizes": "512x512", "type": "image/png" } ],
  "start_url": ".", "display": "standalone", "theme_color": "black", "background_color": "white" }
```
* Pocket Bartender adds: `id: "/"`, `scope: "/"`, `start_url: "/?source=pwa"`, a 512 px `purpose: "maskable"` icon, `shortcuts` (Snap my bar, Mocktails). See `../examples/01-manifest/`.
* iOS still reads `<link rel="apple-touch-icon">` (180×180) for the Home Screen icon (long-standing Safari behaviour; verify on device).
