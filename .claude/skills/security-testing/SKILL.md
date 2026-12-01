---
name: security-testing
description: "Test Pocket Bartender's security controls: console auth and CSRF, path allow-list fuzzing, content flags, double-approve idempotency, the build sandbox, secrets in the bundle. Use when changing the console, functions or security settings, and before every release."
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
- Switches: `CONSOLE_ENABLED` unset → every console route off before auth; `CONSOLE_APPROVE_ENABLED` unset → Approve refused, Reject still works. Per-user limits (vision 30, messages 200, proposals 20) and a missing `DAILY_TOKEN_BUDGET` (503, fail closed) behave as specified.
- CSRF failure is 403 `csrf_failed` and happens before any Supabase call.
- Sandbox: `npm test` runs inside the sandbox (canary `tests/guards/sandbox-canary.test.ts` passes), `npm run test:guards` runs `sandbox-runner.meta.ts`; a hostile test writing to `node_modules`/`src` fails the build; the tree-clean guard is the last build step. `tests/guards/**` is human-only: a proposal touching it is rejected.
- Build-sandbox hostile tests (all must fail the build or be caught): leftover process (`setsid`, `env -i setsid`) surviving the test run; env leak (a test reading secrets from `process.env`); function-import shadow extension (a test adding a file that shadows a function import by extension); reading `/proc/<pid>/environ` of ancestors; config shadow: a `src/jsconfig.json`, nested `tsconfig.json` or nested `package.json` above a bundled file must fail `tests/guards/function-imports.test.ts`.
- Two concurrent Approves → exactly one commit; base SHA moved → `conflict`, no commit.
- `dist/` contains no `sk-ant-`, `github_pat_`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `sb_secret_`, `service_role`.
- Response headers on `/` and `/console/` include the CSP (with the exact Supabase origin, no wildcard) and `frame-ancestors 'none'`.
Report failures to the orchestrator with a hand-off to `security-expert` and the owning engineer.
