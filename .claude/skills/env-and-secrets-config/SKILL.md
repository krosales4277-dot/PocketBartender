---
name: env-and-secrets-config
description: "Manage Pocket Bartender's environment variables and secrets on Netlify: names, scopes, secret marking, rotation, and keeping them out of the browser bundle. Use when adding, using or rotating a key or config value."
metadata:
  roster-id: S11
  owner: netlify-engineer
---

# Environment variables and secrets

| Name | Secret | Used by |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | vision, console chat |
| `GITHUB_TOKEN` | yes | proposal approve (fine-grained PAT, D2) |
| `GITHUB_REPO` / `GITHUB_BRANCH` | no | `krosales4277-dot/PocketBartender` / `main` |
| `SUPABASE_URL` | no | browser (`VITE_SUPABASE_URL`) + every function; scope Builds + Functions (D7) |
| `SUPABASE_PUBLISHABLE_KEY` | no (public by design) | browser (`VITE_SUPABASE_PUBLISHABLE_KEY`) + every function; scope Builds + Functions (D7) |
| `CONSOLE_ENABLED` / `CONSOLE_APPROVE_ENABLED` | no | switches, on only when exactly `true`; unset = off (`docs/runbooks/netlify-env.md`) |
| `COCKTAILDB_API_KEY` | yes in prod | drinks proxy (`1` in dev) |
| `DAILY_TOKEN_BUDGET` | no | cost guard; required (missing → 503 fail closed) |

Rules:
- **Builds scope holds only** `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`: build-time tests can read ancestor environments (`/proc`). Everything else is Functions-only.
- Set in Netlify (UI/CLI/API), scope **Functions** only, mark **Contains secret values**. Keys ≤ 255 chars, values ≤ 5,000 chars.
- Read only in functions via `process.env`. Never import env in `src/`; never use a public bundler prefix (`VITE_…`) for a secret.
- Never commit `.env` files; `.env*` stays in `.gitignore`.
- CI greps `dist/` for `sk-ant-`, `github_pat_`, `ghp_`, `sb_secret_`, `service_role` and fails if found.
- **Never create a Supabase secret (`sb_secret_…`) or service-role key** in Netlify, CI or the repo (D7). `CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` were removed by D7. The Google OAuth client secret lives only in the Supabase dashboard.
- Rotation: GitHub token every 30–90 days; Anthropic key on suspicion. The publishable key can be rotated in Supabase if abused (then update both env scopes and redeploy).
- Never print env values in logs, errors or agent output.
- A changed value only takes effect after a **new deploy** (Netlify docs). Rotation = change value → trigger deploy → verify.
- In Lambda compatibility mode all function env vars together must stay under **4 KB**: keep values short.
- Never set `ANTHROPIC_BASE_URL` on Netlify: the SDK would send requests there.
