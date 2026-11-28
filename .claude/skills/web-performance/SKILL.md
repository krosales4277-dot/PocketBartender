---
name: web-performance
description: "Keep Pocket Bartender fast on phones: Lighthouse CI budgets, bundle size, image sizes, function latency and cold starts, cache hit rates. Use when adding dependencies, images or endpoints, and in release checks."
metadata:
  roster-id: S32
  owner: qa-engineer
---

# Web performance

Budgets (mobile, Lighthouse CI on the Deploy Preview):
- Performance score ≥ 90; LCP < 2.5 s; CLS < 0.1; INP < 200 ms.
- Initial JS ≤ 120 KB gzipped; CSS ≤ 30 KB gzipped.
- Drink images: use `/small` or `/medium` TheCocktailDB variants, `loading="lazy"`, explicit width/height.
- Upload photo ≤ 1568 px long edge, ~200–400 KB JPEG.

Functions:
- `/api/drinks` p95 < 800 ms with warm Blobs cache; log cache hit rate.
- `/api/vision` p95 < 8 s.
- Keep function bundles small (import only what's used) to cut cold starts.

Practices: code-split the console (lazy load `/console`), precache only the shell, avoid layout shift for chips and result cards, prefer CSS over JS animation, check `backdrop-filter` cost on low-end Android (fallback to opaque if janky).
