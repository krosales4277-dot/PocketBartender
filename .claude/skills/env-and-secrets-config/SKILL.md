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
| `ANTHROPIC_API_KEY` | yes | vision, console chat, background jobs |
| `GITHUB_TOKEN` | yes | proposal approve (fine-grained PAT, D2) |
| `GITHUB_REPO` / `GITHUB_BRANCH` | no | `krosales4277-dot/PocketBartender` / `main` |
| `CONSOLE_PASSWORD_HASH` | yes | console login (scrypt hash) |
| `SESSION_SECRET` | yes | cookie HMAC (≥ 32 random bytes) |
| `INTERNAL_JOB_SECRET` | yes | jobs → background function |
| `COCKTAILDB_API_KEY` | yes in prod | drinks proxy (`1` in dev) |
| `DAILY_TOKEN_BUDGET` | no | cost guard |

Rules:
- Set in Netlify (UI/CLI/API), scope **Functions** only, mark **Contains secret values**. Keys ≤ 255 chars, values ≤ 5,000 chars.
- Read only in functions via `process.env`. Never import env in `src/`; never use a public bundler prefix (`VITE_…`) for a secret.
- Never commit `.env` files; `.env*` stays in `.gitignore`.
- CI greps `dist/` for `sk-ant-`, `github_pat_`, `ghp_` and fails if found.
- Rotation: GitHub token every 30–90 days; Anthropic key and session secret on suspicion. Rotating `SESSION_SECRET` logs everyone out (fine).
- Never print env values in logs, errors or agent output.
- A changed value only takes effect after a **new deploy** (Netlify docs). Rotation = change value → trigger deploy → verify.
- In Lambda compatibility mode all function env vars together must stay under **4 KB**: keep values short.
- Never set `ANTHROPIC_BASE_URL` on Netlify: the SDK would send requests there.
