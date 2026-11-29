# Pocket Bartender

Snap a photo of what you have (or what you're eating) and get the best drinks you can make with it.
An installable web app (PWA) on Netlify. Recipes come only from TheCocktailDB; Claude reads the photo.

Project docs: `docs/README.md` (index), `docs/decisions.md` (the lead's decisions D1 to D8), `docs/adr/` (architecture decisions).

## Architecture in brief

- **Static front end** (Vite + TypeScript, `src/`) and a service worker (`sw/`) so it installs and works offline on cached data.
- **Netlify Functions** (`netlify/functions/`) hold every secret and talk to TheCocktailDB, Claude and GitHub. No servers of our own (D1).
- **Netlify Blobs** keep caches, proposals, budgets and rate counters.
- **Supabase Auth** (the one external service, D7): sign-in with email or Google, and a `profiles` table with the role. Every function checks the token and the role. Only `super_admin` may use the Agent Console.
- **Agent Console** (`/console`, `super_admin` only): chat with the team's agents, review their proposals, Approve commits to `main` (D4). Off until you switch it on (see "Staged release").
- Free Netlify plan (D3): two rate-limit rules, `/api/vision` and `/api/drinks/*`.

More: `docs/03-architecture-netlify.md`, `docs/adr/0002-full-app.md`, `docs/security/threat-model-v1.md`.

## Run it locally

Needs Node 22.12 or later.

```bash
npm ci
npm run dev:netlify  # Vite + functions together on http://localhost:8888 (needs the Netlify CLI login and a linked site for env vars)
npm run dev          # Vite only (no functions, no service worker)
npm run build        # the same pipeline Netlify runs (see "Tests" below)
npm run preview      # serves dist/ on http://127.0.0.1:4173 with the real _headers and _redirects
```

For `netlify dev`, bring the site's variables in with `netlify env:import` or link the site. Never commit `.env*` files.

## Environment variables

Set in Netlify, Project configuration, Environment variables. **Names only here; never put values in code, docs or logs.** A changed value takes effect after a new deploy. Full table, rules and rotation steps: `docs/runbooks/netlify-env.md`.

| Name | Scope | Secret | Context | Notes |
|---|---|---|---|---|
| `SUPABASE_URL` | Builds + Functions | no | all | Exactly `https://<project-ref>.supabase.co`; also written into the CSP `connect-src` at build |
| `SUPABASE_PUBLISHABLE_KEY` | Builds + Functions | no (public by design) | all | Never a secret or service-role key |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Builds | no | all | Same values as the two above; these reach the browser |
| `ANTHROPIC_API_KEY` | Functions | yes | Production | Photo reading and console chat. Set a monthly spend limit in the Claude Console first |
| `DAILY_TOKEN_BUDGET` | Functions | no | all | **Required.** Missing or invalid: Claude routes answer 503 (fail closed). Per-user daily limits are fixed in code: vision 30, console messages 200, proposals 20 |
| `COCKTAILDB_API_KEY` | Functions | yes in Production | all | `1` is the free test key and returns thin results; a **Premium key is recommended for a public launch** |
| `GITHUB_TOKEN` | Functions | yes | Production | Fine-grained token, this repo only, Contents read/write, no Workflows or Pull requests (D2) |
| `GITHUB_REPO`, `GITHUB_BRANCH` | Functions | no | all | `krosales4277-dot/PocketBartender` and `main` |
| `CONSOLE_ENABLED` | Functions | no | Production | Unset means off. Only the exact value `true` turns the console on |
| `CONSOLE_APPROVE_ENABLED` | Functions | no | Production | Unset means off. Only `true` turns Approve on, and only after the sandboxed test run is merged and security signs off |

Do not set `ANTHROPIC_BASE_URL` or `GITHUB_API_URL`, and never create a Supabase secret or service-role key. No secret goes in the Builds scope.

## Deploy on Netlify

`netlify.toml` sets the build (`npm run build`, publish `dist`, functions in `netlify/functions`).

1. Netlify, **Add new project, Import an existing project, GitHub**, pick this repository. (Existing site: Project configuration, Build and deploy, Continuous deployment, Link repository.)
2. **Branch to deploy: `main`.** Every push to `main` deploys to production, including the console's Approve commits; branches and pull requests get Deploy Previews. Turn off Deploy Previews for fork pull requests.
3. Add the environment variables above with the right scope and the secret flag (`docs/runbooks/netlify-env.md`).
4. Set up sign-in: follow `docs/runbooks/supabase-setup.md` (Supabase project, redirect URLs, email confirmation, Google, and the owner-only `super_admin` grant). Then set the four Supabase variables and redeploy.
5. Check the deploy log: `test:sandboxed: tests passed`, `check:keys: ok`, `write-csp:`, `check:secrets: ... clean`, `check:tree-clean: working tree clean`. Then open the site, install it, and sign in.

### Staged release of the Agent Console

1. Deploy with `CONSOLE_ENABLED` and `CONSOLE_APPROVE_ENABLED` unset. The console answers nothing.
2. Set `CONSOLE_ENABLED=true`, redeploy, and try chat and proposals as `super_admin`. Approve is still off.
3. After the sandboxed test run (`docs/runbooks/build-sandbox.md`) is merged and `security-expert` signs off, set `CONSOLE_APPROVE_ENABLED=true` and redeploy.

To stop at any stage, delete the variable and redeploy.

### Rollback

Netlify, **Deploys**, pick the last good deploy, **Publish deploy**; then revert the bad commit on `main` so Git matches. Write what happened in `docs/qa/incidents.md`.

## Tests

| Command | What |
|---|---|
| `npm test` | Unit, contract and function tests (Vitest) in a sandbox: Node's permission model allows writes only to a temp folder, and `node_modules` is checked before and after |
| `npm run test:guards` | Meta-tests for the sandbox and its integrity check |
| `npm run test:e2e` | Playwright and axe on phone viewports against `dist/` (needs `npx playwright install chromium`) |
| `npm run test:sql` | Proves the Supabase row-level-security policies on a throwaway PostgreSQL |
| `npm run check` | lint, typecheck, `npm test`, `npm run test:guards` |
| `npm run build` | `check`, key check, Vite build and service worker, model-ID check, CSP step, secret scan of `dist/`, then the tree-clean guard (last) |

`npm run test:raw` runs Vitest without the sandbox for quick local work; the sandbox canary fails there on purpose. Never skip or disable a test to get a green build.

## The team

Thirteen project agents work on this repo, each with its own skills and knowledge folder. Who does what: `docs/expert-roster.md`. Start a session with `claude --agent orchestrator`. Changes to `netlify/`, `netlify.toml`, `.github/`, `.claude/`, `CLAUDE.md` and dependency files are made in normal sessions with the lead's approval, never through the Agent Console.
