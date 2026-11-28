---
name: security-testing
description: "Test Pocket Bartender's security controls: console auth and CSRF, path allow-list fuzzing, content flags, double-approve and background-retry idempotency, secrets in the bundle. Use when changing the console, functions or security settings, and before every release."
metadata:
  roster-id: S30
  owner: qa-engineer
---

# Security testing

Must pass before any release and on every change to console, functions, headers or auth:
- No cookie / bad HMAC / expired cookie → 401 on every `/api/console/*` route.
- POST with `Sec-Fetch-Site: cross-site` or `same-site`, wrong `Origin`, or missing `x-pb-console` → 403.
- Login: wrong password → generic error; 6th attempt in a minute → 429; daily lockout works.
- Allow-list fuzz (proposal **and** approve): `../netlify.toml`, `src/../.github/x.yml`, `/etc/passwd`, `src\a.ts`, `%2e%2e/x`, `SRC/a.ts`, NUL byte, 300-char path, `.claude/agents/x.md`, `package.json`, `public/_headers` → all rejected. 11 files or a 300 KB file → rejected.
- Content with `sk-ant-`, `github_pat_`, `ghp_`, `-----BEGIN`, `process.env` → rejected.
- Two concurrent Approves → exactly one commit; base SHA moved → `conflict`, no commit.
- Background job invoked twice for one job id → one set of side effects.
- `dist/` contains no `sk-ant-`, `github_pat_`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`.
- Response headers on `/` and `/console/` include the CSP and `frame-ancestors 'none'`.
Report failures to the orchestrator with a hand-off to `security-expert` and the owning engineer.
