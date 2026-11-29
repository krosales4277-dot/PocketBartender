# Netlify environment variables

Names only. Never write values here. Set in Netlify: Site configuration, Environment variables. A changed value takes effect only after a **new deploy**. Sources: D2, D3, D7, D8, `docs/06-auth-and-roles.md`, `knowledge/netlify-engineer/docs/netlify-env-vars.md`.

| Name | Scope | Context | Secret flag | Read by | Rotation |
|---|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | Functions | **Production only** | Yes | vision, console chat | On suspicion; also keep a monthly spend limit in the Claude Console (D8 #13) |
| `GITHUB_TOKEN` | Functions | Production only | Yes | proposal Approve, console `read_file` (D8 #9) | Fine-grained PAT, this repo only, Contents read/write, no Workflows or PRs (D2). Rotate every 30-90 days |
| `GITHUB_REPO` | Functions | All | No | Approve, `read_file` | Changes only if the repo moves |
| `GITHUB_BRANCH` | Functions | All (Production `main`) | No | Approve, `read_file` | n/a |
| `COCKTAILDB_API_KEY` | Functions | All (`1` is the free test key; Premium key in Production) | Yes in Production | drinks proxy. **The free key returns thin results** (small filter lists, no "popular" picks); a **Premium key is recommended before a public launch** | When the Premium key is reissued |
| `DAILY_TOKEN_BUDGET` | Functions | All | No | cost guard on every Claude route. **Required**: missing or invalid makes the Claude routes answer 503 `budget_not_configured` (fail closed). Per-user daily limits are fixed in code (`USER_DAILY_LIMITS`): vision 30, console messages 200, proposals 20 | Tune after the monthly usage check |
| `CONSOLE_ENABLED` | Functions | Production (and any preview you want the console on) | No | every `/api/console/*` function. **Unset = off**: only the exact value `true` turns it on, and the check runs before auth | Switch off to disable the console at once (then redeploy) |
| `CONSOLE_APPROVE_ENABLED` | Functions | Production | No | Approve only. **Unset = off**: only the exact value `true` turns it on. Turn it on **only after the sandboxed test run (C-1a, `docs/runbooks/build-sandbox.md`) is merged and `security-expert` has signed off** | Switch off to stop all commits from the console (then redeploy) |
| `SUPABASE_URL` | Builds + Functions | All | No | every function; `scripts/write-csp.mjs` (CSP origin) | Changes only with a new Supabase project |
| `SUPABASE_PUBLISHABLE_KEY` | Builds + Functions | All | No (public by design) | every function | Rotate in Supabase if abused, update all four Supabase vars, redeploy |
| `VITE_SUPABASE_URL` | Builds | All | No | browser bundle (`src/lib/supabase.ts`); `write-csp.mjs` falls back to it | Same value as `SUPABASE_URL` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Builds | All | No (public) | browser bundle | Same value as `SUPABASE_PUBLISHABLE_KEY` |

## Rules

- `SUPABASE_URL` must be exactly `https://<project-ref>.supabase.co` (20 lowercase letters or digits, no slash, path or wildcard). Any other value **fails the build** in `scripts/write-csp.mjs`. If `SUPABASE_URL` and `VITE_SUPABASE_URL` are both set they must match.
- Unset Supabase variables are allowed (a Deploy Preview without Supabase): the build passes and `connect-src` stays `'self'`.
- Only the `VITE_SUPABASE_*` pair reaches the browser. No other name may use the `VITE_` prefix.
- Never create a Supabase secret (`sb_secret_...`) or service-role key anywhere (D7). The Google OAuth client secret lives only in the Supabase dashboard.
- Never set `ANTHROPIC_BASE_URL`. `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` were removed by D7.
- **No `INTERNAL_JOB_SECRET`**: there are no background jobs in v1 (D8). Do not create it.
- **Never set `GITHUB_API_URL` or `ANTHROPIC_BASE_URL` on Netlify.** Both redirect where a secret is sent. The code fixes the base URLs; `GITHUB_API_URL` is a test-only override honoured under `netlify dev` on loopback hosts only.
- **Staged release of the console:** (1) deploy with both switches unset; (2) set `CONSOLE_ENABLED=true`, check chat and proposals as `super_admin` with Approve still off; (3) after C-1a is merged and Vera signs off, set `CONSOLE_APPROVE_ENABLED=true`. Each step is one variable change plus a new deploy; undo by deleting the variable and redeploying.
- **The test step is sandboxed** (`npm test` runs Vitest under Node's permission model and fingerprints `node_modules`). Never put a secret in the Builds scope; see `docs/runbooks/build-sandbox.md` for why network is not covered.
- **No secret gets the Builds scope.** `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` and `COCKTAILDB_API_KEY` (Production) are Functions-only: the build runs agent-written tests, so anything in the build scope is visible to them.
- **Set a monthly spend limit in the Claude Console** (Settings, Limits) before turning on the console chat or vision in Production (D8 #13). `DAILY_TOKEN_BUDGET` is the second guard, not the first.
- The build fails if `VITE_SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_PUBLISHABLE_KEY` (whichever are set) is not a publishable key (`sb_publishable_...`, or a legacy JWT whose role is `anon`), or if the two differ. A service-role or secret key is rejected by name only; the value is never printed.
- Production builds without any Supabase variables still pass (sign-in shows "not set up yet") until the Supabase runbook is done.
- A custom Supabase domain (not `<ref>.supabase.co`) is rejected by the build on purpose. Using one needs a human change to `scripts/write-csp.mjs` and its test, reviewed by `security-expert`.
- Keep all function variables together under 4 KB.
- Deploy Previews: use a separate Supabase preview project if you want sign-in there (D8 #8); no Deploy Previews for fork PRs.
- `.env*` files are never committed. For `netlify dev`, use `netlify env:import` or the linked site's variables.

## Set or rotate (any variable)

1. Netlify, Site configuration, Environment variables, edit the value. For secrets, tick "Contains secret values" and scope to Functions.
2. Deploys, Trigger deploy, "Deploy site".
3. Check: the deploy log shows `test:sandboxed: tests passed, node_modules unchanged`, `check:keys: ok`, `check:model-ids: ... clean`, `write-csp:`, `check:secrets: ... clean` and `check:tree-clean: working tree clean`; the signed-in feature works.
4. Undo: restore the old value, redeploy. For a leaked secret, revoke it at the provider first.
