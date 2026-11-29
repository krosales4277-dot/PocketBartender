# Decision log

Decisions made by the project lead. Newest first. Each entry says what was decided, what it changes, and where the details live.

## 2026-11-28 — Launch defaults

### D8. Defaults for the open product questions, accepted by the lead

* **Decision (as given):** "accept whatever answer you need to launch this now you can either IBA classics or our own favourite counts. The reasons come from Lou's score and etc". The orchestrator proposed the defaults below and the lead accepted them as defaults on 2026-11-28.
* **The defaults:**
  1. **Today's top / most popular:** TheCocktailDB Premium `popular.php` when `COCKTAILDB_API_KEY` is a Premium key; otherwise a clearly labelled "Classic picks" list of IBA classics looked up by id, rotated daily (deterministic by date). Never show invented popularity numbers.
  2. **Reasons:** generated from the mixology score inputs (coverage against My bar, IBA status, balance, the ingredient list), no weather term (D6), shown as plain statements derived from data. Score shown 0–100 by rescaling (raw ÷ max × 100); sort by raw score.
  3. **Favourites of the week and month:** the user's own favourites, stored on the device (IndexedDB, with timestamps). No server counts: no personal data on the server and no public write endpoint to abuse.
  4. **Sign-in scope (narrows D7):** public screens (home, drinks, How it works, Resources) work without signing in; `/api/drinks/*` is public, cached and rate-limited. `/api/vision` requires sign-in (it costs money). The Agent Console requires `super_admin`. D7's "every function checks the token" now reads: every function that costs money or changes code checks the token and role.
  5. **Second Free-plan rate-limit rule:** `/api/drinks/*` (D3, D7 question 3).
  6. **Role mechanism:** read `profiles.role` on every request (ADR 0001; D7 question 2).
  7. **Approve:** sign-in within the last 5 minutes is mandatory. MFA for `super_admin` is recommended, not required for v1 (D7 question 4).
  8. **Deploy Previews:** a separate Supabase preview project is recommended; previews must build and work without Supabase env vars (D7 question 5).
  9. **Console chat `read_file`:** uses the same `GITHUB_TOKEN` (Contents read/write, this repo only) for now; a separate read-only token is a later improvement.
  10. **Security and architecture additions:** `security-expert`'s write-deny additions to the console allow-list (`src/shared/**`, the service-worker source `sw/**`, `src/pages/console/**`, `docs/decisions.md`) and `software-architect`'s build-time checks are accepted.
  11. **"/guide/":** link to https://mcp-api.netlify.app/guide/ from the Resources page.
  12. **Account deletion (v1):** the app says "email us to delete your account", and the owner deletes it in the Supabase dashboard. Self-service deletion is a follow-up (D7 question 6).
  13. **Anthropic spend:** the lead sets a monthly spend limit in the Claude Console; the README says how.
* **Follow-up choices made during the Wave 2 reviews (2026-11-28, under the lead's "accept whatever answer you need to launch this now"):**
  * **Score scale (refines #2):** fixed scale, display = round(raw ÷ 121 × 100) clamped 0–100 (121 = 100 coverage + 10 exact + 6 IBA + 5 balance), so a drink's score never changes with the list. Sort by raw. Bands: Great ≥ 80, Good ≥ 40, Partial below.
  * **Classic picks:** an explicit IBA name → TheCocktailDB id table, looked up by id only. Names with no record are dropped (Brandy Crusta, Hanky Panky, Vieux Carré); Martinez = 17256.
  * **Allergen keywords** include Worcestershire (fish) as well as dairy, egg and nuts. An unknown `strAlcoholic` is shown as "Alcoholic" (safe side).
  * **Agent Console URLs:** `/console`, `/console/agents/:id`, `/console/proposals/:id`; the page is titled "Agents". Tab bar hidden on console chat and proposal pages. Visible tab label stays "Favourites".
  * **No background jobs in v1:** console work is streamed chat with a `continue` event plus `propose_change`. No `console-jobs` / `agent-run-background` functions and no `INTERNAL_JOB_SECRET`. Revisit in v1.1.
  * **Claude limits:** chat `max_tokens` 8,000 per call, effort `low`; history ≤ 40 messages, ≤ 32 KB each, ≤ 160 KB total, rejected (400) when over. Server-side refusal fallback on. Unknown model alias → refused, never a silent fallback.
  * **Budget:** Blobs store `budgets`; `DAILY_TOKEN_BUDGET` is required — missing/invalid → 503 `budget_not_configured` (fail closed); used up → 429 with `Retry-After`; `/api/vision` may use at most 70 % of the daily budget; per-user daily counters for vision and the console.
  * **`GITHUB_API_URL`** (test-only) is honoured only under `netlify dev` and only for loopback hosts; the SDK base URLs are fixed in code.
  * **Build guards:** a final build step fails when any tracked file changed during the build (agent-written tests run in the build); function code gets its own typecheck; a sandboxed test run is prototyped before Approve is switched on in production.
  * **Browser auth client:** `@supabase/auth-js` (`AuthClient`) instead of `@supabase/supabase-js`, whose bundle contains the literal `sb_secret_`; the unused `@supabase/supabase-js` dependency is removed. The owner's `super_admin` grant requires a confirmed email.
  * **Google sign-in button** uses Google's "G" mark per Google's branding guidelines.
  * **Production builds without Supabase** still succeed (sign-in shows "not set up yet") until the lead finishes the Supabase runbook.
  * **Staged release:** `CONSOLE_ENABLED` gates the Agents page; `CONSOLE_APPROVE_ENABLED` gates Approve separately (off until the sandboxed build tests, [ADR 0003](adr/0003-sandboxed-build-tests.md), are signed off by `security-expert`). Per-user daily limits: vision 30, console messages 200, proposals 20. Food pairing is v1.1. (Approved by the lead via the main session, 2026-11-29.)
* **Supersedes:** D7 open questions 1–6 (answered above); D3/D7 second-rule question (answered: `/api/drinks/*`).
* **Owners:** `orchestrator` (record), `mixology-expert` (1–3), `security-expert` and `supabase-auth-engineer` (4, 6–10, 12), `netlify-engineer` (5, 8), `api-integration-expert` (1), `agent-console-engineer` (9).

## 2026-11-28 — Accounts and roles

### D7. Sign-in with Supabase Auth; only `super_admin` may use the Agent Console

* **Decision (as given):** "Add login with Supabase Auth. Users can register and log in with email and password (sign up, log in, log out, forgot password) and with Continue with Google (signInWithOAuth, provider google). Add a profiles table linked to auth.users with a role column (default user, row level security so people read only their own row and can never change their role). Only the super_admin role can open the Agents page, chat with agents, or Approve changes; every Netlify Function checks the Supabase access token and the role on every request. Use only the Supabase project URL and publishable key, never the secret key."
* **What this supersedes (old text left in place below, marked):**

  | Earlier decision or design | What changes |
  |---|---|
  | **D1** "no other servers" | Supabase (Auth + one Postgres table, `profiles`) is now an external service the app depends on. Netlify is still the only host we deploy to; there is still no server of our own. Every function now calls Supabase to check the caller's role. |
  | **D3** second rate-limit rule on `/api/console/login` | That endpoint goes away: sign-in happens at Supabase. The Free plan still allows 2 rules. Rule 1 stays on `/api/vision`. **Proposed** for rule 2: `/api/drinks/*` (anyone can create an account, and drinks calls TheCocktailDB). **Lead to confirm** (question 3). |
  | **D3** "The console uses the app-level password gate" and the password gate in `04-agent-console.md` §7.2, the `auth-and-sessions` skill (scrypt `CONSOLE_PASSWORD_HASH`, HMAC cookie `SESSION_SECRET`) | Replaced by Supabase sign-in plus the `super_admin` role. `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET` and the `__Host-pb_session` cookie are no longer used. |
  | CSP `connect-src 'self'` (03 §3, D5 note) | Becomes `connect-src 'self' https://<project-ref>.supabase.co`: the browser talks to our `/api/*` and to our own Supabase project only (exact origin, no wildcard). D5 itself (links, not proxies) is unchanged. |
  | "No accounts" (privacy skill, 01 user data) | Accounts exist (email, or Google identity). "My bar", favourites and preferences still stay on the device. |
  | Public app usable without signing in | Every function checks the token, so the drinks and photo features need a signed-in account too. Cached recipes still work offline. **Lead to confirm** (question 1). |

* **Not changed:** D2 (fine-grained PAT), D4 (Approve commits straight to `main`), D5 (links, not proxies), D6 (no weather). Approve keeps the path allow-list, content checks, base-SHA check, budgets and audit trail, and now also needs `super_admin` **and** a sign-in in the last 5 minutes.
* **How we apply it** (details in `06-auth-and-roles.md`, ADR `adr/0001-supabase-auth-and-roles.md`):
  * Browser: supabase-js with `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`, PKCE, session in `localStorage`; every `/api/*` call sends `Authorization: Bearer <access token>`.
  * Functions: verify the token against the project's JWKS, then read `profiles.role` with the caller's own token under RLS on **every** request; `/api/console/*` requires `super_admin`.
  * Database: `profiles` (role `user` | `super_admin`, default `user`), RLS read-own-row only, no API writes, created by a trigger on `auth.users`. `super_admin` is set only by the owner in the Supabase SQL editor.
  * No Supabase secret or service-role key anywhere, ever. The Google client secret lives only in the Supabase dashboard.
* **Owners:** `supabase-auth-engineer` (new agent, Juno), `security-expert` (review), `agent-console-engineer` (console gate and Approve), `mobile-pwa-expert` (screens), `ux-designer-apple-hig` (flows and copy), `netlify-engineer` (env vars, CSP, redirect URLs for Deploy Previews), `qa-engineer` (tests).
* **Knowledge caveat:** supabase.com and developers.google.com were blocked when this was written; notes marked PENDING VERIFICATION must be checked before the build (`knowledge/supabase-auth-engineer/docs/00-sources-and-verification-status.md`).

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

> **Partly superseded by D7 (2026-11-28):** the `/api/console/login` rule and the app-level password gate below no longer apply. Sign-in moved to Supabase; the second rule's new target is a question for the lead.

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

> **Partly superseded by D7 (2026-11-28):** Supabase (Auth and the `profiles` table) is now an external service. There is still no server of our own.

* **Decision:** Pocket Bartender is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers.
* **Details:** `03-architecture-netlify.md`, team in `expert-roster.md`.

## Still open

* ~~From D7 questions 1–6~~: answered by D8 (defaults accepted by the lead).

* Whether to use a cheaper Claude model for the high-volume photo step (measure on a labelled photo set first).
* Age-notice wording and the privacy notice for photos.
* When to buy TheCocktailDB's Premium key (required before public launch or any app-store release).
