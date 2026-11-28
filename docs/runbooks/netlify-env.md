# Netlify environment variables

Names only. Never write values here. Set in Netlify: Site configuration, Environment variables. A changed value takes effect only after a **new deploy**. Sources: D2, D3, D7, D8, `docs/06-auth-and-roles.md`, `knowledge/netlify-engineer/docs/netlify-env-vars.md`.

| Name | Scope | Context | Secret flag | Read by | Rotation |
|---|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | Functions | Production (and Previews only if you want console/vision tested there) | Yes | vision, console chat, background jobs | On suspicion; also keep a monthly spend limit in the Claude Console (D8 #13) |
| `GITHUB_TOKEN` | Functions | Production only | Yes | proposal Approve, console `read_file` (D8 #9) | Fine-grained PAT, this repo only, Contents read/write, no Workflows or PRs (D2). Rotate every 30-90 days |
| `GITHUB_REPO` | Functions | All | No | Approve, `read_file` | Changes only if the repo moves |
| `GITHUB_BRANCH` | Functions | All (Production `main`) | No | Approve, `read_file` | n/a |
| `COCKTAILDB_API_KEY` | Functions | All (`1` is the free test key; Premium key in Production) | Yes in Production | drinks proxy | When the Premium key is reissued |
| `DAILY_TOKEN_BUDGET` | Functions | All | No | cost guard on every Claude route | Tune after the monthly usage check |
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
- `INTERNAL_JOB_SECRET` (Functions, secret): only if console background jobs stay in scope. Not set until Theo confirms a background function exists.
- Keep all function variables together under 4 KB.
- Deploy Previews: use a separate Supabase preview project if you want sign-in there (D8 #8); no Deploy Previews for fork PRs.
- `.env*` files are never committed. For `netlify dev`, use `netlify env:import` or the linked site's variables.

## Set or rotate (any variable)

1. Netlify, Site configuration, Environment variables, edit the value. For secrets, tick "Contains secret values" and scope to Functions.
2. Deploys, Trigger deploy, "Deploy site".
3. Check: the deploy log shows `write-csp:` and `check:secrets: ... clean`; the signed-in feature works.
4. Undo: restore the old value, redeploy. For a leaked secret, revoke it at the provider first.
