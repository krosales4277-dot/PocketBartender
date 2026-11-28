# Decision log

Decisions made by the project lead. Newest first. Each entry says what was decided, what it changes, and where the details live.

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

* **From D7 (asked 2026-11-28):**
  1. Must people sign in to use the drinks and photo features, or only for the Agent Console? (As written, every function checks the token, so yes.)
  2. Role check: we chose reading `profiles.role` on every request (instant demotion, one extra call) over a custom access-token claim. Confirm.
  3. Second Free-plan rate-limit rule: `/api/drinks/*` (proposed), or something else?
  4. Approve step-up: sign-in within 5 minutes. Also require MFA (TOTP, `aal2`) for the `super_admin` account?
  5. Deploy Previews: a separate Supabase project for previews, or allow `deploy-preview-*` redirect URLs on the production project?
  6. Account deletion: how people delete their account (needed for the privacy notice).

* Whether to use a cheaper Claude model for the high-volume photo step (measure on a labelled photo set first).
* Age-notice wording and the privacy notice for photos.
* When to buy TheCocktailDB's Premium key (required before public launch or any app-store release).
