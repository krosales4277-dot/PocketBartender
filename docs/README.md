# Pocket Bartender — research docs

Context for the team of expert agents that will build Pocket Bartender: an installable web app (PWA) on Netlify where you snap a photo of what you have (or what you're eating) and get the best drinks you can make, using TheCocktailDB for recipes and Claude for reading the photo. It also includes an **Agent Console** where the owner can chat with the agents in `.claude/agents` and approve code changes they propose.

Researched 2026-11-28 from the official docs listed in each file. Statements marked **(inference)** are our design recommendations, not quotes.

## Index

| # | File | Answers |
|---|------|---------|
| 1 | [01-use-case-and-perfect-drink.md](01-use-case-and-perfect-drink.md) | User flows; TheCocktailDB endpoints, fields, free vs premium limits; ingredient normalisation; the scoring formula for the "perfect drink"; food pairing; where Claude fits; responsible use |
| 2 | [02-pwa-installability.md](02-pwa-installability.md) | What makes it installable on Android and iPhone; manifest; camera; service-worker caching; when to use Capacitor instead |
| 3 | [03-architecture-netlify.md](03-architecture-netlify.md) | Static site + Functions architecture; Netlify limits; repo layout; `netlify.toml`/`_headers`; env vars; Blobs; Claude API usage and a vision example |
| 4 | [04-agent-console.md](04-agent-console.md) | Listing agents, chat, propose → approve → commit → redeploy; password gate; fine-grained GitHub token; path allow-list; rate limits; long jobs within 60 s / 15 min limits |
| 5 | [05-testing-and-accessibility.md](05-testing-and-accessibility.md) | Test pyramid, key cases, security tests, WCAG 2.2 AA checklist, CI outline |

## Key decisions at a glance

1. **PWA first, no native wrapper** for launch. iPhone users install via *Share ▸ Add to Home Screen* (no install prompt on iOS); Android gets an in-app Install button via `beforeinstallprompt`.
2. **Recipes only from TheCocktailDB; Claude never invents a recipe.** Claude turns photos into structured ingredient lists and writes short explanations; ranking is deterministic code.
3. **Buy TheCocktailDB's premium key before public release.** The free key `1` is for development/education; multi-ingredient filtering and full lists (the free ingredient list stops at 100) are premium. Once we have it, it's a secret, so all CocktailDB calls go through a Function proxy with a Blobs cache.
4. **All secrets live in Netlify env vars scoped to Functions** (`ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `SESSION_SECRET`, …). The browser only talks to `/api/*` on our own origin.
5. **Netlify time limits:** 60 s for normal and streaming functions, 15 min for background functions (no streaming, 256 KB payload, automatic retries). Chat streams in short turns; long agent work runs as a background job tracked in Blobs and polled by the browser.
6. **Agent changes need human approval.** Agents can only *propose*; the server re-checks a strict path allow-list (no functions, config, CI, agent files or dependencies) and commits via the GitHub API only when the user clicks Approve. A push to `main` triggers the Netlify redeploy. Moving to branch + Deploy Preview + merge is recommended once there are real users.
7. **GitHub token:** fine-grained PAT, this repository only, *Contents: read and write*, no *Workflows*, 30–90 day expiry.
8. **Claude model default:** `claude-opus-5-5` (thinking always on; tune `effort`; no forced `tool_choice`; handle `stop_reason: "refusal"`). Each agent's frontmatter `model` maps to an API model ID.
9. **Accessibility target:** WCAG 2.2 AA; the camera is never the only way to enter ingredients.

## Open questions for the owner

* Plan level on Netlify (Free allows only **2** code-based rate-limit rules; Pro allows 5 and has site Password Protection).
* Direct commits to `main` vs branch + PR + Deploy Preview for approved changes.
* Whether to use a cheaper Claude model for the high-volume photo step (measure on a labelled photo set first).
* Age-gate wording and privacy notice for photos.
* When to buy TheCocktailDB's premium key (needed before public launch or app-store release).

## How this was researched

The cloud session that wrote these docs couldn't reach `thecocktaildb.com` directly (blocked by its network settings), so pages and live API responses were read through the Firecrawl scraping tool. Every page was read on 2026-11-28; check the linked sources again if something seems out of date, especially plan limits and pricing.
