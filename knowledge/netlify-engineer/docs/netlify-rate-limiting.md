# Netlify rate limiting

Source: https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ (read 2026-11-28).

* Function rules live in the function's exported `config` (needs `path` and `rateLimit`); **they can't be defined in `netlify.toml`**.
* Code-based rules per project: **Free / Starter / Personal: 2**; Pro / Enterprise: 5; Enterprise with High-Performance Edge: 100 (+ UI rules).
* `windowSize` default 60 s, max 180. Aggregation per domain + IP for everyone; per domain only for Enterprise HP Edge.
* On limit: block with **HTTP 429**, or rewrite to another path.
* Our two rules (decision D3, changed by D7): `/api/vision`, and `/api/console/login` until D7 moved sign-in to Supabase. Proposed replacement for rule 2: `/api/drinks/*` (lead to confirm).
