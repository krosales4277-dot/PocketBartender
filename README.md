# Pocket Bartender

Snap a photo of what you have (or what you're eating) and get the best drinks you can make with it.
An installable web app (PWA) on Netlify. Recipes come from TheCocktailDB.

**Status:** Phase 1 (app shell, PWA, security headers, CI) is built. Drinks, photo reading, sign-in and
the Agent Console come next (`docs/07-build-plan.md`). Project docs: `docs/README.md`; decisions: `docs/decisions.md`.

## Run it locally

Needs Node 22.12 or later.

```bash
npm ci
npm run build        # lint + typecheck + unit tests + vite build + service worker + dist/ secret grep
npm run preview      # serves dist/ on http://127.0.0.1:4173 with the real _headers and _redirects
npm run test:e2e     # Playwright + axe on phone viewports (needs Playwright's Chromium)
npm run dev          # Vite dev server (no service worker in dev)
```

## Deploy on Netlify

`netlify.toml` sets everything; the build needs no environment variables yet.

1. Netlify → **Add new project → Import an existing project → GitHub** → pick this repository.
   (If the site already exists: **Project configuration → Build & deploy → Continuous deployment → Link repository**.)
2. **Branch to deploy: `main`.** Build command and publish directory come from `netlify.toml`
   (`npm run build`, `dist`, functions in `netlify/functions`). If the UI shows other values, clear them or set
   exactly these.
3. Deploy. Every push to `main` deploys to production; other branches and pull requests get Deploy Previews.
4. Check: the site opens, Settings → "Install the app" shows install help, and the browser's DevTools →
   Application shows the manifest and an active service worker.

Rollback: **Deploys** → pick the last good deploy → **Publish deploy**, then revert the commit on `main`.

## Environment variables (later phases)

Set in Netlify → Project configuration → Environment variables. Names only here; never put values in code or docs.

| Name | Scope | Secret | Needed from |
|---|---|---|---|
| `SUPABASE_URL` | Builds, Functions | no | Phase 2 (sign-in) |
| `SUPABASE_PUBLISHABLE_KEY` | Builds, Functions | no (public by design) | Phase 2 |
| `COCKTAILDB_API_KEY` | Functions | yes (Premium key) | Phase 3 (drinks) |
| `ANTHROPIC_API_KEY` | Functions | yes | Phase 3 (photo) / Phase 4 (console) |
| `DAILY_TOKEN_BUDGET` | Functions | no | Phase 3 |
| `GITHUB_TOKEN` | Functions | yes (fine-grained PAT, this repo, Contents read/write) | Phase 4 |
| `GITHUB_REPO`, `GITHUB_BRANCH` | Functions | no | Phase 4 |
| `INTERNAL_JOB_SECRET` | Functions | yes | Phase 4 |

Never create or use a Supabase secret or service-role key. Set a monthly spend limit for the Anthropic API key in the Claude Console.
