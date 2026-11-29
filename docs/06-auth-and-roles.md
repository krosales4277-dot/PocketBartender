# 06 · Sign-in, roles and the Supabase security model

> Decision **D7** (2026-11-28). Design by `supabase-auth-engineer` (Juno) and `software-architect`, security model by `security-expert`. Narrowed by **D8** (#4 sign-in scope, #6 roles, #7 Approve, and the "no background jobs in v1" follow-up). Code: `netlify/functions/_shared/auth.ts` (tests `tests/unit/auth.test.ts`), `src/lib/supabase.ts`, `src/auth/`, SQL proof `tests/sql/prove-rls.ts`. **(inference)** marks our design choices. Supabase and Google facts were checked against the official docs on 2026-11-29; the per-claim record with links is at the end of `docs/runbooks/supabase-setup.md`.

## 1. In one paragraph

People sign in with Supabase Auth: email and password (with email confirmation), or Continue with Google. The PWA keeps the Supabase session and sends the access token to our Netlify Functions as `Authorization: Bearer …`. **Every function that costs money or changes code, on every request** (D8 #4), verifies that token against our Supabase project's public signing keys and then reads the caller's role from the `profiles` table using the caller's own token, so row level security only lets them see their own row. Roles are `user` (everyone, by default) and `super_admin` (set by the project owner in the Supabase dashboard, nowhere else). Only `super_admin` can open the Agents page, chat with agents or Approve, and Approve also needs a sign-in in the last 5 minutes. Public screens and `/api/drinks/*` need no account (D8 #4). Only the project URL and the publishable key are ever used; no Supabase secret key exists in this project.

## 2. Pieces

```
 Phone (PWA)                                   Netlify                                  Supabase project
 ┌──────────────────────────┐  /api/* + Bearer ┌────────────────────────────────┐ JWKS  ┌───────────────────────────┐
 │ supabase-js (PKCE)       │─────────────────▶│ every function:                │──────▶│ /auth/v1/.well-known/jwks │
 │  session in localStorage │                  │  1 verify token (JWKS, cached) │       │ /rest/v1/profiles (RLS)   │
 │ sign-in screens          │                  │  2 read profiles.role (RLS)    │──────▶│ Auth: users, Google, email│
 │ /auth/callback|confirm|  │──── sign in ────────────────────────────────────────────▶ │ Postgres: public.profiles │
 │       reset              │◀─── redirect back (allow-listed URLs) ────────────────────│                           │
 └──────────────────────────┘                  └────────────────────────────────┘       └─────────┬─────────────────┘
                                                                                                  │ OAuth
                                                                                         ┌────────▼─────────┐
                                                                                         │ Google           │
                                                                                         └──────────────────┘
```

## 3. Who can do what

Every function that costs money or changes code checks the token and the role on every request (D8 #4). The guard to call is named in the last column; anything else is denied by default.

| Route | `user` | `super_admin` | No / bad token | Guard (`_shared/auth.ts`) |
|---|---|---|---|---|
| `GET /api/drinks/*` | yes | yes | **yes (public, D8 #4)**: cached, rate-limited, never needs a token; the browser never sends one (`apiFetch`) | none |
| `POST /api/vision` | yes | yes | 401 | `requireUser` |
| `GET /api/console/*` (Agents list, proposals) | 403 | yes | 401 | `requireSuperAdmin` |
| `POST /api/console/chat`, `POST …/proposals/:id/reject` | 403 | yes | 401 | `requireConsoleWrite` (POST + `Sec-Fetch-Site` + `Origin` + `x-pb-console: 1`, then super_admin) |
| `POST /api/console/proposals/:id/approve` | 403 | yes + signed in ≤ 5 min (+ `aal2` if the lead turns MFA on) | 401 | `requireRecentSuperAdmin` (= `requireConsoleWrite` + recency) |
| any other path | 404/403 | 404/403 | 401 | — |

Console writes that fail the request checks get **403 `csrf_failed`**; a console write that isn't a POST gets **405 `method_not_allowed`** (with `Allow: POST`). Codes and statuses come from `src/shared/contracts/errors.ts` (`AUTH_ERROR_CODES`, `ERROR_STATUS`), which the guard imports and re-exports.

**No background jobs in v1** (D8 follow-up): there is no `console-jobs`, no `agent-run-background` and no `INTERNAL_JOB_SECRET`. Console work is streamed chat with a `continue` event plus `propose_change`.

The Agents page in the PWA is hidden unless the server says the caller is `super_admin` (a `GET /api/console/agents` that returns 200). Hiding is only for comfort; the server check is the control.

A scheduled function (if any) has no caller and no route and may only refresh the public TheCocktailDB cache.

## 4. Browser

* Client: `AuthClient` from `@supabase/auth-js` with the same options `createClient()` would pass, plus `flowType: "pkce"` (D8 follow-up: supabase-js's bundle contains the secret-key prefix literal). PKCE keeps tokens out of the redirect URL (source: auth-js 2.119.2 types).
* `apiFetch()` only calls same-origin `/api/*` paths, sends `Authorization: Bearer <access token>` to signed-in routes, and **never** sends it to public `/api/drinks/*` (tested). Values come from public build config (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`). They aren't secrets: the publishable key is designed for browsers and protected by RLS.
* Flows and copy: `docs/design/auth-flows.md`. Calls: skill `supabase-auth-flows`.
* **Session storage decision (inference):** keep supabase-js's default **`localStorage`**.

  | Option | Pros | Cons |
  |---|---|---|
  | `localStorage` (chosen) | Works with the installed PWA and offline start; no extra server; tokens go only in the `Authorization` header, so classic CSRF doesn't apply | **Any XSS can read the access and refresh tokens** |
  | `sessionStorage` | Gone when the tab closes | The installed PWA would ask people to sign in at every launch |
  | HttpOnly cookies set by our Functions | JS can't read them | Needs our own token exchange/refresh endpoints (a mini auth server), cookie CSRF defences again, and more code on the path that guards Approve |

  Because XSS = account takeover, these controls are **required**: CSP `script-src 'self'` (no inline scripts, no third-party scripts or CDNs), no `innerHTML`/`dangerouslySetInnerHTML` with recipe text, agent output, diffs or user text, dependencies only via human-reviewed changes, and Approve's 5-minute re-sign-in (a stolen token from an older sign-in can't Approve). Sign-out uses `scope: "local"`, and the access token stays valid until it expires (source: auth-js `signOut` JSDoc).
* The service worker never caches Supabase responses or `/auth/*` data; it doesn't intercept cross-origin requests at all.

## 5. Functions: token and role on every request

Code: `netlify/functions/_shared/auth.ts`, a copy of `knowledge/supabase-auth-engineer/examples/auth-guard.ts`. Skill `supabase-jwt-in-functions`.

1. Token only from `Authorization: Bearer`.
2. **Verify locally with JWKS** (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, cached 10 min like supabase-js). Accept `ES256`/`RS256` with a known `kid`. Check `exp`, `iss`, `aud`, `role = authenticated`, `sub`. This is what supabase-js `getClaims()` does for asymmetric keys (source: auth-js 2.119.2); `getClaims` doesn't check `iss`/`aud`, so we add those. **The Supabase project must use asymmetric JWT signing keys** (Project Settings → JWT Keys; https://supabase.com/docs/guides/auth/signing-keys). The production project signs with ES256 (its public JWKS read on 2026-11-29). A project still on the legacy shared secret publishes an empty JWKS, and the guard answers `503 auth_not_configured`.
3. **Role: read `profiles.role` with the caller's own token (chosen)**, not a custom access-token claim:
   * Demotion works on the next request. A claim would last until the token expires.
   * No custom access-token hook to configure.
   * Uses only the publishable key. RLS guarantees a user can only ever read their own role.
   * Cost: one small `rest/v1` call per request (inference: tens of ms, same region). Acceptable for our traffic.
4. Fail closed: Supabase down, a non-JSON or non-array profiles reply, or a timeout (5 s) → 503 `auth_unavailable`; PostgREST 401 → 401 `invalid_token`; zero or more than one row → 403 `no_profile`; any role value other than `user`/`super_admin` → 403 `forbidden`. Claims: `exp` missing or not a number → 401 `invalid_token`; `nbf` more than 30 s in the future → 401 `invalid_token`.
5. Errors use the shared `{ error: { code, message } }` shape with generic messages; tokens are never logged.
6. **No background jobs in v1** (D8 follow-up). If they come back in v1.1, the design is: the starter checks `super_admin`, stores `requestedBy: sub`, forwards the caller's `Authorization` header; the background function re-runs the guard on start and on every retry and requires `sub === job.requestedBy`; tokens are never stored in Blobs.

Proven by `examples/01-verify-jwt-and-role.ts`: role matrix; tampered, `none`, `HS256`, foreign-key, wrong-issuer, expired and anon tokens rejected (by the function itself, not only by Supabase); role in `user_metadata`/`app_metadata`/custom claims ignored; demotion immediate; JWKS cached and key rotation handled; only the publishable key is sent; Supabase down → 503.

## 6. Database: `profiles`, RLS and the super_admin runbook

SQL: `knowledge/supabase-auth-engineer/examples/03-profiles-rls/profiles.sql`, proven on PostgreSQL 16 by `prove-rls.ts`. Skill `supabase-rls-and-roles`.

* `public.profiles(id → auth.users(id) on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), created_at)`.
* RLS on; one policy: select own row (`(select auth.uid()) = id`).
* `revoke all` from `anon`, `authenticated`; `grant select` to `authenticated`. **No insert/update/delete policy or grant.** So users can never change their role, insert a profile or delete one.
* Trigger on `auth.users` (security definer, empty `search_path`) inserts `(id)` only, so role = `'user'`, whatever the sign-up metadata says.
* Second lock: a `before update` trigger refuses any role change made by `anon`/`authenticated`, even if someone later adds an update grant.
* Migrations: `supabase/migrations/0001_profiles.sql` (the above) and `0002_lock_rls_auto_enable.sql`, which removes `EXECUTE` on the pre-existing `SECURITY DEFINER` function `public.rls_auto_enable()` from `public`, `anon`, `authenticated` (Security Advisor lints 0028/0029). Its event trigger `ensure_rls` stays enabled and still turns RLS on for new tables. Both are applied to production (0002 on 2026-11-29, lead's approval; Security Advisor shows no warnings) and must be applied to the preview project too (runbook step 8, check query returns `f`). `prove-rls.ts` proves both.

**Runbook: grant `super_admin` (project owner only)**: `docs/runbooks/supabase-setup.md` step 10. The SQL only matches a **confirmed** email (`email_confirmed_at is not null`, D8 follow-up) and must report `UPDATE 1`; `UPDATE 0` means the email is wrong or unconfirmed. `tests/sql/prove-rls.ts` runs that exact SQL from the runbook (unconfirmed → `UPDATE 0`, confirmed → `UPDATE 1`, removal → `UPDATE 1`). Log every grant or removal below (no email addresses).

| Date | Change | Reason | By |
|---|---|---|---|
| — | (none yet) | | |

## 7. Approve: re-authentication

`reauthenticate()` in supabase-js sends a one-time code that only `updateUser()` (password change) consumes, so a Function can't check it (source: auth-js JSDoc). Instead, **Approve requires a recent sign-in**: the token's `amr` entry for `password` or `oauth` must be ≤ 5 minutes old; otherwise the API answers 401 `reauth_required`, the console dispatches `OPEN_SIGN_IN_EVENT` (`src/shared/contracts/mount.ts`, reason `reauth`), the app shell opens the sign-in sheet in `reauth` mode ("Confirm it's you", email read-only, password or Google) in its `<dialog>`, and Approve is retried once. Order of checks: POST, `Sec-Fetch-Site`, `Origin`, `x-pb-console: 1` (cheap, before any Supabase call), then token, then `super_admin`, then recency, then (optional) `aal2`, then the unchanged approval pipeline: path allow-list, content checks (now also flagging `sb_secret_`, `service_role`, `SUPABASE_SECRET`), base-SHA conflict check, budgets, idempotent state machine, audit trail. Proven by `examples/02-approve-step-up.ts` and `tests/unit/auth.test.ts`. Verified 2026-11-29: Google sign-in is recorded as `amr` method `oauth` (https://supabase.com/docs/guides/auth/jwt-fields); a token refresh does not renew `amr` timestamps (Supabase Auth source: only a sign-in or verification calls `AddClaimToSession`), so a refreshed token from an old sign-in still gets `reauth_required`. A session from a reset or confirmation link has `amr` `recovery`/`otp`, which doesn't count. QA confirms both on the live project before release.

## 8. Continue with Google and redirect URLs (verified 2026-11-29; steps in the runbook)

| Where | Setting |
|---|---|
| Google Cloud → OAuth client (Web) → Authorized redirect URIs | `https://<project-ref>.supabase.co/auth/v1/callback` only |
| Google Auth Platform → Branding, Data Access | scopes `openid` + `userinfo.email` + `userinfo.profile` only; app name, support email, privacy policy URL |
| Supabase → Auth → Providers → Google | client ID + client secret (**secret only here**, never Netlify/repo/browser) |
| Supabase → Auth → URL configuration → Site URL | `https://<site>.netlify.app` |
| Supabase → Auth → URL configuration → Redirect URLs | exact: `https://<site>.netlify.app/auth/callback`, `/auth/confirm`, `/auth/reset`; `http://localhost:8888/auth/callback` (netlify dev); Deploy Previews: see below |

**Deploy Previews (D8 #8):** a separate free Supabase project for previews (its own URL/key in the Deploy Preview context), so preview builds never receive production sessions; previews also work with no Supabase variables. Supabase accepts any URL on the Site URL's own origin and otherwise matches allow-list globs against the full URL (query included); a tight preview entry is `https://deploy-preview-*--<site>.netlify.app/auth/*` (https://supabase.com/docs/guides/auth/redirect-urls). `netlify-engineer` owns the Netlify side.

## 9. Email confirmation and password reset

* Confirm email **on**. Sign-up shows "Check your email", and the link goes to `/auth/confirm`.
* Reset: `/auth/reset` shows "Set a new password" (`updateUser`). Copy never reveals whether an email has an account.
* iPhone: Mail opens links in Safari, not in the installed PWA, so a PKCE verifier stored in the PWA isn't there (auth-js fails with `pkce_code_verifier_not_found`). Email templates link with `token_hash`, and the pages call `verifyOtp({ token_hash, type })`, Supabase's documented PKCE pattern (https://supabase.com/docs/guides/auth/passwords). If a default `?code=` link is opened in another browser anyway, the page says so honestly ("This link opened in a different browser…", plus "You can close this tab…" on `/auth/confirm`) instead of "expired".
* Google round trip and Back: the sheet locks Continue with Google on "Opening Google…" until the browser leaves. If the person comes back with Back and the browser restores the page from the back/forward cache, a `pageshow` listener (`persisted: true`) unlocks it; the listener is removed when the sheet is destroyed.
* Email sending: the built-in sender allows 2 emails per hour and is not for production; custom SMTP before launch (https://supabase.com/docs/guides/auth/auth-smtp).

## 10. Headers

```
Content-Security-Policy: default-src 'self'; img-src 'self' https://www.thecocktaildb.com data: blob:; connect-src 'self' https://<project-ref>.supabase.co; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```
* `connect-src` gets the **exact** project origin, never `https://*.supabase.co` (a wildcard would let injected code send tokens to an attacker's Supabase project). Google needs no `connect-src`: OAuth is a top-level navigation.
* `public/_headers` is human-only (not in the Agent Console allow-list). The origin is written at build time from `SUPABASE_URL` by `scripts/write-csp.mjs` (`netlify-engineer`).
* Functions keep setting their own `cache-control: no-store` and `x-content-type-options` on auth errors.

## 11. Environment variables

| Name | Secret? | Scope | Used by |
|---|---|---|---|
| `SUPABASE_URL` | no | Builds + Functions | browser client (`VITE_SUPABASE_URL`), every function |
| `SUPABASE_PUBLISHABLE_KEY` | no (public by design) | Builds + Functions | browser client (`VITE_SUPABASE_PUBLISHABLE_KEY`), profile reads |
| ~~`CONSOLE_PASSWORD_HASH`~~, ~~`SESSION_SECRET`~~ | — | — | **removed** (D7) |

**Never** create a Supabase secret key (`sb_secret_…`) or service-role key in Netlify, CI or the repo. CI's secret grep and the Agent Console content flags reject `sb_secret_` and `service_role`.

## 12. Rate limits (Free plan, D3 as changed by D7)

| Rule | Status |
|---|---|
| 1. `/api/vision` 10/min per IP+domain | unchanged |
| 2. ~~`/api/console/login`~~ | removed: sign-in is at Supabase, which applies its own auth rate limits (https://supabase.com/docs/guides/auth/rate-limits) |
| 2. **`/api/drinks/*` 60/min per IP+domain** | decided (D8 #5): drinks is public, the most-called function and spends TheCocktailDB quota. Console routes are `super_admin`-only and keep Blobs counters and budgets |

Requests to signed-in routes without a valid token are rejected before any Claude or GitHub call.

## 13. Threat model (owner: `security-expert`)

| # | Threat | Severity | Control | Test |
|---|---|---|---|---|
| T1 | Forged or tampered token | Critical | JWKS signature check in the function; `ES256`/`RS256` only; `iss`/`aud`/`exp`/`role` checks | ex. 01 |
| T2 | User makes themselves super_admin (metadata, header, direct SQL via API) | Critical | Role only from `profiles`; no write grants/policies; trigger ignores metadata; guard trigger | ex. 01 + 03 |
| T3 | Secret/service key leaks or gets used | Critical | Never created; CI grep + content flags for `sb_secret_`, `service_role` | CI |
| T4 | XSS steals the session from `localStorage` | High | Strict CSP, no untrusted HTML, no third-party scripts; Approve needs sign-in ≤ 5 min; optional MFA | E2E CSP check, code review |
| T5 | Stolen token used after logout | Medium | Access-token lifetime 1 hour (Supabase default), local sign-out, re-sign-in for Approve; demote via SQL in an emergency (instant, because the role is read per request) | ex. 01 (demotion) |
| T6 | Cross-site request triggers Approve or a console write | High | Bearer header (not cookie) + `Sec-Fetch-Site` + `Origin` + `x-pb-console` (`requireConsoleWrite`, 403 `csrf_failed`) | ex. 02, unit tests |
| T7 | OAuth redirect to an attacker or a preview build | High | Exact redirect allow-list; PKCE; separate preview project or tight preview pattern; no fork previews | manual config check |
| T8 | Account enumeration via sign-up/reset messages | Low | Same copy for known and unknown emails | E2E |
| T9 | Brute force / mass sign-up | Medium | Supabase Auth rate limits (docs), 2 emails/hour until SMTP; vision + drinks Netlify rules; Claude budget | config check |
| T10 | Supabase outage | Medium | Fail closed (503); cached recipes still work offline | ex. 01 |
| T11 | Profile row missing (trigger failure) | Low | 403 `no_profile`; trigger tested | ex. 01 + 03 |
| T12 | JWKS fetched on every cold start | Low | Cache per instance; refetch rate-limited | ex. 01 |

## Sources

* `@supabase/supabase-js` and `@supabase/auth-js` 2.119.2 source and JSDoc from the npm registry (read 2026-11-28): `createClient`, `flowType`, `storage`, `signUp`, `signInWithPassword`, `signInWithOAuth`, `resetPasswordForEmail`, `verifyOtp`, `reauthenticate`, `signOut`, `getClaims`, `getUser`, `JWKS_TTL`, `getAlgorithm`, `AMREntry`, `isNewApiKey`.
* PostgreSQL 16.15, run locally by `knowledge/supabase-auth-engineer/examples/03-profiles-rls/prove-rls.ts`.
* Supabase docs and Supabase Auth server source, read 2026-11-29: see the verification record in `docs/runbooks/supabase-setup.md`.
* Google sign-in branding guidelines (https://developers.google.com/identity/branding-guidelines) and the official asset bundle, read 2026-11-29 (the Continue with Google button, `src/auth/ui.ts`).
