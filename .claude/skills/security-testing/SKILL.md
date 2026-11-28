---
name: security-testing
description: "Test Pocket Bartender's security controls: console auth and CSRF, path allow-list fuzzing, content flags, double-approve and background-retry idempotency, secrets in the bundle. Use when changing the console, functions or security settings, and before every release."
metadata:
  roster-id: S30
  owner: qa-engineer
---

# Security testing

Must pass before any release and on every change to console, functions, headers or auth:
- No token / tampered / `alg: none` / `HS256` / foreign-project / wrong issuer / anon / expired token → 401 on every function (D7).
- `user` role → 403 on every `/api/console/*` route; roles in metadata, custom claims or headers are ignored; demotion applies on the next request.
- Approve with a sign-in > 5 min old → 401 `reauth_required`.
- SQL (real Postgres): no insert/update/delete on `profiles` as `anon`/`authenticated`; sign-up metadata can't set role.
- POST with `Sec-Fetch-Site: cross-site` or `same-site`, wrong `Origin`, or missing `x-pb-console` → 403.
- Sign-in/sign-up/reset copy is identical for known and unknown emails.
- Allow-list fuzz (proposal **and** approve): `../netlify.toml`, `src/../.github/x.yml`, `/etc/passwd`, `src\a.ts`, `%2e%2e/x`, `SRC/a.ts`, NUL byte, 300-char path, `.claude/agents/x.md`, `package.json`, `public/_headers` → all rejected. 11 files or a 300 KB file → rejected.
- Content with `sk-ant-`, `github_pat_`, `ghp_`, `-----BEGIN`, `process.env` → rejected.
- Two concurrent Approves → exactly one commit; base SHA moved → `conflict`, no commit.
- Background job invoked twice for one job id → one set of side effects.
- `dist/` contains no `sk-ant-`, `github_pat_`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `sb_secret_`, `service_role`.
- Response headers on `/` and `/console/` include the CSP (with the exact Supabase origin, no wildcard) and `frame-ancestors 'none'`.
Report failures to the orchestrator with a hand-off to `security-expert` and the owning engineer.
