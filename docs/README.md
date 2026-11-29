# Pocket Bartender — research docs

Context for the team of expert agents that will build Pocket Bartender: an installable web app (PWA) on Netlify where you snap a photo of what you have (or what you're eating) and get the best drinks you can make, using TheCocktailDB for recipes and Claude for reading the photo. It also includes an **Agent Console** where the owner can chat with the agents in `.claude/agents` and approve code changes they propose.

Researched 2026-11-28 from the official docs listed in each file. Statements marked **(inference)** are our design recommendations, not quotes.

## Index

| # | File | Answers |
|---|------|---------|
| 1 | [01-use-case-and-perfect-drink.md](01-use-case-and-perfect-drink.md) | User flows; TheCocktailDB endpoints, fields, free vs premium limits; ingredient normalisation; the scoring formula for the "perfect drink"; food pairing; where Claude fits; responsible use |
| 2 | [02-pwa-installability.md](02-pwa-installability.md) | What makes it installable on Android and iPhone; manifest; camera; service-worker caching; when to use Capacitor instead |
| 3 | [03-architecture-netlify.md](03-architecture-netlify.md) | Static site + Functions architecture; Netlify limits; repo layout; `netlify.toml`/`_headers`; env vars; Blobs; Claude API usage and a vision example |
| 4 | [04-agent-console.md](04-agent-console.md) | Listing agents, chat, propose → approve → commit → redeploy; console access (super_admin, D7; the old password gate is superseded); fine-grained GitHub token; path allow-list; rate limits; long jobs within 60 s / 15 min limits |
| 5 | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) | Test pyramid, key cases, security tests, WCAG 2.2 AA checklist, CI outline |
| 6 | [06-auth-and-roles.md](06-auth-and-roles.md) | Supabase sign-in (email, Google), the `profiles` table and RLS, the token + role check in every function, Approve re-sign-in, CSP, env vars, threat model (D7) |
| 7 | [07-build-plan.md](07-build-plan.md) | The build, phase by phase, with owners and reviews |
| — | [qa/phase-1.md](qa/phase-1.md) | What Phase 1 built (app shell, PWA, headers, CI), how to run the checks, TODO for Phase 2 |
| — | [adr/0001-supabase-auth-and-roles.md](adr/0001-supabase-auth-and-roles.md) | ADR 0001: Supabase sign-in, `profiles.role`, the guard in every function |
| — | [adr/0002-full-app.md](adr/0002-full-app.md) | ADR 0002: routes, endpoints, contracts (`src/shared/contracts/`), error codes, Blobs stores, budgets, build-time checks |
| — | [adr/0003-sandboxed-build-tests.md](adr/0003-sandboxed-build-tests.md) | ADR 0003: agent-written tests run sandboxed during the build (Node permission model, `node_modules` fingerprint, tree-clean), the accepted gaps, and why Approve stays off until `security-expert` signs it off |
| — | [security/threat-model-v1.md](security/threat-model-v1.md) | Threat model for v1: assets, attackers, controls, residual risks |
| — | [runbooks/netlify-env.md](runbooks/netlify-env.md) | Netlify env vars: names, scopes, secret marking, rotation |
| — | [runbooks/build-sandbox.md](runbooks/build-sandbox.md) | The sandboxed test run: how `npm test` runs, what was measured, the guard tests, the known gaps, how to undo |
| — | [runbooks/supabase-setup.md](runbooks/supabase-setup.md) | Setting up the Supabase project, Google sign-in, the `profiles` table and the owner's `super_admin` grant |
| — | [design/app-flows.md](design/app-flows.md) | Screens, URLs, navigation and acceptance criteria for every flow |
| — | [design/copy.md](design/copy.md) | All user-facing copy (strings by key) |
| — | [design/visual-spec.md](design/visual-spec.md) | Liquid Glass visual spec: materials, type, colour, motion |
| — | [design/auth-flows.md](design/auth-flows.md) | Sign-in screens, states and copy |
| — | [design/contrast.md](design/contrast.md) | Contrast results for the design tokens (tested on every build) |
| — | [notes/scoring.md](notes/scoring.md) | The drink score: inputs, fixed 0–100 scale, bands, reasons |
| — | [notes/classic-picks-ids.md](notes/classic-picks-ids.md) | IBA classic name → TheCocktailDB id table for "Classic picks" |
| — | [decisions.md](decisions.md) | The lead's decisions (D1–D8) and what is still open |
| — | [expert-roster.md](expert-roster.md) | The 13 agents, their 35 skills, and who shares each skill |
| — | [agent-brains.md](agent-brains.md) | Each agent's model (opus / sonnet / haiku) and why, first name, personality and knowledge folder |
| — | [../knowledge/README.md](../knowledge/README.md) | Each agent's own knowledge: official-doc notes with sources, and worked examples that run (`knowledge/verify.sh`) |

## Key decisions at a glance

1. **PWA first, no native wrapper** for launch. iPhone users install via *Share ▸ Add to Home Screen* (no install prompt on iOS); Android gets an in-app Install button via `beforeinstallprompt`.
2. **Recipes only from TheCocktailDB; Claude never invents a recipe.** Claude turns photos into structured ingredient lists and writes short explanations; ranking is deterministic code.
3. **Buy TheCocktailDB's premium key before public release.** The free key `1` is for development/education; multi-ingredient filtering and full lists (the free ingredient list stops at 100) are premium. Once we have it, it's a secret, so all CocktailDB calls go through a Function proxy with a Blobs cache.
4. **All secrets live in Netlify env vars scoped to Functions** (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `DAILY_TOKEN_BUDGET`, …). The browser talks to `/api/*` on our own origin and, for sign-in, to our own Supabase project with the public URL and publishable key only (D7).
5. **Netlify time limits:** 60 s for normal and streaming functions, 15 min for background functions (no streaming, 256 KB payload, automatic retries). Chat streams in short turns and sends `continue` near the limit. **v1 has no background jobs** (D8 follow-up; revisit in v1.1).
6. **Agent changes need human approval.** Agents can only *propose*; the server re-checks a strict path allow-list (no functions, config, CI, agent files or dependencies) and commits via the GitHub API only when the user clicks Approve. **Decided (D4): Approve commits straight to `main`**, and that push triggers the Netlify redeploy.
7. **GitHub token (decided, D2):** fine-grained PAT, this repository only, *Contents: read and write*, no *Workflows*, 30–90 day expiry.
8. **Claude model default:** Opus 5.5 (thinking always on; tune `effort`; no forced `tool_choice`; handle `stop_reason: "refusal"`). Each agent's frontmatter `model` alias maps to an API model ID in `netlify/functions/_shared/models.ts`, the only file that contains model IDs; no request accepts a model.
9. **Accessibility target:** WCAG 2.2 AA; the camera is never the only way to enter ingredients.
10. **Netlify Free plan (decided, D3, D8 #5):** 2 rate-limit rules: `/api/vision` and `/api/drinks/*` (**decided**, D8 #5). Console routes use per-user daily counters in the `budgets` Blobs store.
11. **No proxy for external articles (decided, D5):** drink-making articles (e.g. National Bartending) are plain outbound links.
12. **No weather (decided, D6).**
13. **Accounts with Supabase Auth (decided, D7):** email/password or Google; `profiles.role` = `user` | `super_admin` with RLS; only `super_admin` can use the Agent Console; every function that costs money or changes code checks token and role (narrowed by D8 #4). Partly supersedes D1 and D3. See [06-auth-and-roles.md](06-auth-and-roles.md).
14. **Launch defaults (decided, D8):** Classic picks (IBA) unless a Premium key gives popular drinks; reasons from the score on a fixed 0–100 scale; favourites are local; public screens and `/api/drinks/*` work without sign-in; second rate-limit rule `/api/drinks/*`; daily Claude budget fails closed and vision may use at most 70 % of it. Details and the Wave 2 follow-ups: [decisions.md](decisions.md) D8, [ADR 0002](adr/0002-full-app.md).

## Decisions and open questions

All decisions, and the questions still open, are in [decisions.md](decisions.md). The team that builds the app is in [expert-roster.md](expert-roster.md); its agents live in `.claude/agents/` and its skills in `.claude/skills/` (see `CLAUDE.md` at the repo root).

## How this was researched

The cloud session that wrote these docs couldn't reach `thecocktaildb.com` directly (blocked by its network settings), so pages and live API responses were read through the Firecrawl scraping tool. Every page was read on 2026-11-28; check the linked sources again if something seems out of date, especially plan limits and pricing.
