# Decision log

Decisions made by the project lead. Newest first. Each entry says what was decided, what it changes, and where the details live.

## 2026-11-28 — Scope

### D6. Weather is out of scope: no Open-Meteo, no location

* **Decision (as given):** "You should not be doing anything with weather, this is not a weather app." and "yes, remove weather everywhere and drop open-meteo from the environment".
* **What this closes:** the open question "Open-Meteo: whether weather-aware suggestions are in scope". Answer: **no**.
* **What was removed (2026-11-28):**
  * the `open-meteo` skill (roster id S13, not reused) and its place in every agent's `skills:` list;
  * Open-Meteo from Felix's (`api-integration-expert`) role, the roster, `CLAUDE.md` and the orchestrator's team table;
  * the weather bonus in the pairing rules, the `/api/weather` function, the `weather` Blobs store and the Open-Meteo quota rules;
  * all location handling, which existed only for weather: no location prompt, no coordinates, `Permissions-Policy: geolocation=()` everywhere;
  * Open-Meteo knowledge notes, fixtures and examples (`knowledge/api-integration-expert/`), the weather ADR example (`knowledge/software-architect/`) and the location microcopy (`knowledge/ux-designer-apple-hig/`).
* **The cloud environment** no longer allows `api.open-meteo.com` (changed by the lead's main session).
* **Not affected:** food pairing from a photo of what you're eating stays (it uses the photo, not the weather).
* **Owners:** `api-integration-expert` and `mixology-expert` (no weather in data or scoring), `security-expert` (no location in privacy rules), `meta-agent` (agents and skills).

## 2026-11-28 — Open questions from the research, round 2

### D5. No proxy for external articles: link out instead

* **Decision (as given):** "No rip-current proxy — link out to the National Bartending / drink-making articles instead."
* **How we apply it:** the app does **not** fetch, cache, re-host or proxy third-party articles (how-to guides, technique pages, drink-making articles such as National Bartending's). It shows a plain outbound link (`target="_blank" rel="noopener noreferrer"`) and the article opens on the publisher's site. No Netlify Function, Blobs cache or service-worker cache for article content.
* **Not affected:** the TheCocktailDB proxy in `03-architecture-netlify.md` stays, because the recipe data is an API (and becomes key-protected with the Premium key), not an article.
* **Owners:** `mixology-expert` chooses and maintains the list of linked articles; `ux-designer-apple-hig` (Wren) designs how outbound links look and are announced ("opens in browser"); `security-expert` keeps `connect-src 'self'` unchanged (links are navigation, not fetches).
* **Note:** "rip-current" doesn't appear in this project's docs, so we read it as "proxy for external articles". If something else was meant, update this entry.

### D4. Approve commits straight to `main`

* **Decision:** when the lead clicks **Approve** in the Agent Console, the change is committed directly to `main`. Netlify's continuous deployment then builds and publishes it.
* **Consequences:**
  * Branch protection rules that block direct pushes must **not** be enabled on `main` (they would make Approve fail).
  * The branch + PR + Deploy Preview flow in `04-agent-console.md` is no longer the plan; it stays documented only as a fallback.
  * Every safeguard has to be in place before Approve: the server-side path allow-list, the diff review, base-SHA conflict check, content checks, and `qa-engineer`'s checks on the proposal. Rollback is Netlify's "publish previous deploy" plus a revert commit.
* **Owners:** `agent-console-engineer` (implementation), `security-expert` (review), `netlify-engineer` (rollback runbook).

### D3. Stay on the Netlify Free plan for now

* **Decision:** Free plan until there's a reason to upgrade.
* **Consequences:**
  * **Only 2 code-based rate-limit rules** per project. They go on the two endpoints that strangers can reach and that cost money or protect access: **`/api/vision`** (public, calls Claude) and **`/api/console/login`** (brute force). Console chat, jobs and proposals are already behind the session cookie and are limited by per-day counters in Netlify Blobs. This replaces the earlier suggestion in `04-agent-console.md` to rate-limit console chat with a Netlify rule.
  * **No Netlify Password Protection** (a Pro feature). The console uses the app-level password gate described in `04-agent-console.md`.
  * Background functions (15 min) are available on the credit-based Free plan, so the long-job design is unchanged.
  * Watch the Free plan's usage limits (build minutes, function invocations, bandwidth) — `netlify-engineer` reports monthly.
* **Owners:** `netlify-engineer`, `security-expert`.

### D2. GitHub access uses a fine-grained personal access token

* **Decision:** a fine-grained PAT, not a GitHub App or classic token.
* **Settings:** resource owner = the repo owner; **Only select repositories → PocketBartender**; permissions **Contents: Read and write** (Metadata read is automatic); **no Workflows**, no Pull requests (not needed now that Approve goes straight to `main`); expiry 30–90 days with a rotation reminder. Stored only as the Netlify env var `GITHUB_TOKEN` (Functions scope, marked secret).
* **Owners:** `security-expert` (policy, rotation), `agent-console-engineer` (use).

### D1. Architecture: PWA on Netlify, no other servers (round 1)

* **Decision:** Pocket Bartender is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers.
* **Details:** `03-architecture-netlify.md`, team in `expert-roster.md`.

## Still open

* Whether to use a cheaper Claude model for the high-volume photo step (measure on a labelled photo set first).
* Age-notice wording and the privacy notice for photos.
* When to buy TheCocktailDB's Premium key (required before public launch or any app-store release).
