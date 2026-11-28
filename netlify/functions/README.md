# Netlify Functions

Empty in Phase 1. Functions arrive in Phase 2/3 (`docs/07-build-plan.md`): every function checks the
Supabase token and role first (D7), sets its own `Content-Type`, `Cache-Control` and
`X-Content-Type-Options` (`_headers` don't apply to functions), and only `/api/vision` plus one more
route may use a `rateLimit` rule (D3, Free plan).
