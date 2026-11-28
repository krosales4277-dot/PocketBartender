---
name: frontend-implementation
description: "Build Pocket Bartender's front end: Vite + TypeScript, components, state, IndexedDB 'My bar', camera capture and client-side photo resize, streaming UI. Use when implementing screens or browser-side features."
metadata:
  roster-id: S07
  owner: mobile-pwa-expert
---

# Front-end implementation

- Stack: Vite + TypeScript, a small UI library (Preact) or vanilla components; keep the JS bundle small (budget in `web-performance`).
- Screens: Home/Snap, Confirm ingredients (chips), Results, Recipe, My bar, Settings, Install help, `/console` (built with `agent-console-engineer`).
- Camera: `<input type="file" accept="image/*" capture="environment">`. Always offer manual entry too.
- Resize before upload: draw to a canvas so the long edge is ≤ 1568 px, `canvas.toBlob(cb, 'image/jpeg', 0.8)`, then base64. Strip nothing else; never upload originals.
- "My bar", favourites, preferences: IndexedDB (small wrapper), with export/import JSON.
- Data: call only `/api/*` on our origin; types from `src/shared/contracts/`.
- Streaming (console chat): read the response body stream, append text, announce via an `aria-live="polite"` region at sensible intervals.
- Outbound article links (D5): `<a href target="_blank" rel="noopener noreferrer">` with "opens in browser" text for screen readers.
- Styling: CSS custom properties from `design-system-tokens`; no hard-coded colours.
- Every interactive element: real `<button>`/`<a>`, accessible name, ≥ 44×44 px touch target.
