# 06 · Sign-in, roles and the Supabase security model

> Decision **D7** (2026-11-28). Design by `supabase-auth-engineer` (Juno) and `software-architect`, security model by `security-expert`. Working, tested code for the risky parts is in `knowledge/supabase-auth-engineer/examples/`. **(inference)** marks our design choices; **PENDING VERIFICATION** marks Supabase or Google facts we could not read yet (supabase.com and developers.google.com were blocked; see `knowledge/supabase-auth-engineer/docs/00-sources-and-verification-status.md`).

## 1. In one paragraph

People sign in with Supabase Auth: email and password (with email confirmation), or Continue with Google. The PWA keeps the Supabase session and sends the access token to our Netlify Functions as `Authorization: Bearer …`. **Every function, on every request**, verifies that token against our Supabase project's public signing keys and then reads the caller's role from the `profiles` table using the caller's own token, so row level security only lets them see their own row. Roles are `user` (everyone, by default) and `super_admin` (set by the project owner in the Supabase dashboard, nowhere else). Only `super_admin` can open the Agents page, chat with agents or Approve, and Approve also needs a sign-in in the last 5 minutes. Only the project URL and the publishable key are ever used; no Supabase secret key exists in this project.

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

| Route | Function | `user` | `super_admin` | No / bad token |
|---|---|---|---|---|
| `GET /api/drinks/*` | drinks | yes | yes | 401 |
| `POST /api/vision` | vision | yes | yes | 401 |
| `GET /api/console/agents` (the Agents page) | console-agents | 403 | yes | 401 |
| `POST /api/console/chat`, `/api/console/jobs` | console-chat, console-jobs | 403 | yes | 401 |
| `GET /api/console/proposals[/:id]` | console-proposals | 403 | yes | 401 |
| `POST /api/console/proposals/:id/approve` / `reject` | console-proposals | 403 | yes + signed in ≤ 5 min (+ `aal2` if the lead turns MFA on) | 401 |
| `agent-run-background` (internal) | background | — | forwarded token of the super_admin who started the job + `INTERNAL_JOB_SECRET` | 401 |
| any other path | — | 403 | 403 | 401 |

The Agents page in the PWA is hidden unless the server says the caller is `super_admin` (a `GET /api/console/agents` that returns 200). Hiding is only for comfort; the server check is the control.

`catalog-refresh` (optional scheduled function) has no caller and no route. It may only refresh the public TheCocktailDB cache. **Lead to confirm** this exception, or we drop that function.

## 4. Browser

* Client: `createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, { auth: { flowType: "pkce" } })`. supabase-js defaults to the implicit flow; PKCE keeps tokens out of the redirect URL (source: auth-js 2.119.2 types). Values come from public build config (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`). They aren't secrets: the publishable key is designed for browsers and protected by RLS.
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
2. **Verify locally with JWKS** (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`, cached 10 min like supabase-js). Accept `ES256`/`RS256` with a known `kid`. Check `exp`, `iss`, `aud`, `role = authenticated`, `sub`. This is what supabase-js `getClaims()` does for asymmetric keys (source: auth-js 2.119.2); `getClaims` doesn't check `iss`/`aud`, so we add those. **The Supabase project must use asymmetric JWT signing keys** (PENDING VERIFICATION: setting name and default). With a symmetric key, `getClaims` would fall back to a network `getUser` call on every request.
3. **Role: read `profiles.role` with the caller's own token (chosen)**, not a custom access-token claim:
   * Demotion works on the next request. A claim would last until the token expires.
   * No auth hook to configure (PENDING VERIFICATION: hook availability on the Free plan).
   * Uses only the publishable key. RLS guarantees a user can only ever read their own role.
   * Cost: one small `rest/v1` call per request (inference: tens of ms, same region). Acceptable for our traffic.
4. Fail closed: Supabase down → 503 `auth_unavailable`; no profile row → 403 `no_profile`.
5. Errors use the shared `{ error: { code, message } }` shape with generic messages; tokens are never logged.
6. **Background jobs:** `console-jobs` checks `super_admin`, stores `requestedBy: sub` in the job, and forwards the caller's `Authorization` header with `x-internal: INTERNAL_JOB_SECRET`. `agent-run-background` re-runs the full check on start and on each automatic retry, and requires `sub === job.requestedBy`. Tokens are never stored in Blobs. If the token has expired by a retry, the job ends with `reauth_required`.

Proven by `examples/01-verify-jwt-and-role.ts`: role matrix; tampered, `none`, `HS256`, foreign-key, wrong-issuer, expired and anon tokens rejected (by the function itself, not only by Supabase); role in `user_metadata`/`app_metadata`/custom claims ignored; demotion immediate; JWKS cached and key rotation handled; only the publishable key is sent; Supabase down → 503.

## 6. Database: `profiles`, RLS and the super_admin runbook

SQL: `knowledge/supabase-auth-engineer/examples/03-profiles-rls/profiles.sql`, proven on PostgreSQL 16 by `prove-rls.ts`. Skill `supabase-rls-and-roles`.

* `public.profiles(id → auth.users(id) on delete cascade, role text not null default 'user' check (role in ('user','super_admin')), created_at)`.
* RLS on; one policy: select own row (`(select auth.uid()) = id`).
* `revoke all` from `anon`, `authenticated`; `grant select` to `authenticated`. **No insert/update/delete policy or grant.** So users can never change their role, insert a profile or delete one.
* Trigger on `auth.users` (security definer, empty `search_path`) inserts `(id)` only, so role = `'user'`, whatever the sign-up metadata says.
* Second lock: a `before update` trigger refuses any role change made by `anon`/`authenticated`, even if someone later adds an update grant.

**Runbook: grant `super_admin` (project owner only)**
1. Sign up in the app with the owner's account and confirm the email (or use Google).
2. Supabase dashboard → SQL editor → paste `grant-super-admin.sql`, replace `OWNER_EMAIL_PLACEHOLDER` with that email (don't save it to the repo) → Run.
3. Check: in the app, sign out and in; the Agents tab appears; `GET /api/console/agents` returns 200.
4. Undo: run the commented "remove" line in the same file.
5. Add a row to the log below (no email addresses).

| Date | Change | Reason | By |
|---|---|---|---|
| — | (none yet) | | |

## 7. Approve: re-authentication

`reauthenticate()` in supabase-js sends a one-time code that only `updateUser()` (password change) consumes, so a Function can't check it (source: auth-js JSDoc). Instead, **Approve requires a recent sign-in**: the token's `amr` entry for `password` or `oauth` must be ≤ 5 minutes old; otherwise the API answers 401 `reauth_required`, the console opens a sign-in sheet (password, or Google), and Approve is retried once. Order of checks: POST, `Sec-Fetch-Site`, `Origin`, `x-pb-console: 1` (cheap, before any Supabase call), then token, then `super_admin`, then recency, then (optional) `aal2`, then the unchanged approval pipeline: path allow-list, content checks (now also flagging `sb_secret_`, `service_role`, `SUPABASE_SECRET`), base-SHA conflict check, budgets, idempotent state machine, audit trail. Proven by `examples/02-approve-step-up.ts`. PENDING VERIFICATION: `amr` timestamps keep the original sign-in time across token refreshes, and Google sign-in is recorded as `oauth`. QA checks both on a real project before release.

## 8. Continue with Google and redirect URLs (PENDING VERIFICATION)

| Where | Setting |
|---|---|
| Google Cloud → OAuth client (Web) → Authorized redirect URIs | `https://<project-ref>.supabase.co/auth/v1/callback` only |
| Google Cloud → consent screen | scopes `openid email profile`; app name, support email, privacy policy URL |
| Supabase → Auth → Providers → Google | client ID + client secret (**secret only here**, never Netlify/repo/browser) |
| Supabase → Auth → URL configuration → Site URL | `https://<site>.netlify.app` |
| Supabase → Auth → URL configuration → Redirect URLs | exact: `https://<site>.netlify.app/auth/callback`, `/auth/confirm`, `/auth/reset`; `http://localhost:8888/auth/callback` (netlify dev); Deploy Previews: see below |

**Deploy Previews (lead decision, question 5):** recommended is a separate free Supabase project for previews (its own URL/key in the Deploy Preview context), so preview builds never receive production sessions. If one project is used, allow only `https://deploy-preview-*--<site>.netlify.app/auth/callback` (wildcard syntax PENDING VERIFICATION) and turn off Deploy Previews for fork PRs. `netlify-engineer` owns the Netlify side.

## 9. Email confirmation and password reset (PENDING VERIFICATION)

* Confirm email **on**. Sign-up shows "Check your email", and the link goes to `/auth/confirm`.
* Reset: `/auth/reset` shows "Set a new password" (`updateUser`). Copy never reveals whether an email has an account.
* iPhone: Mail opens links in Safari, not in the installed PWA, so a PKCE verifier stored in the PWA isn't there. Use email templates that link with `token_hash`, and pages that call `verifyOtp({ token_hash, type })`. The person then returns to the app and signs in. Device test in the build plan.
* Email sending limits and SMTP on the Free plan: PENDING VERIFICATION (Supabase's built-in email is rate-limited; a custom SMTP may be needed before launch).

## 10. Headers

```
Content-Security-Policy: default-src 'self'; img-src 'self' https://www.thecocktaildb.com data: blob:; connect-src 'self' https://<project-ref>.supabase.co; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'
```
* `connect-src` gets the **exact** project origin, never `https://*.supabase.co` (a wildcard would let injected code send tokens to an attacker's Supabase project). Google needs no `connect-src`: OAuth is a top-level navigation.
* `public/_headers` is human-only (not in the Agent Console allow-list). The origin is written at build time from `SUPABASE_URL` (inference) by `netlify-engineer`.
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
| 2. ~~`/api/console/login`~~ | removed: sign-in is at Supabase, which applies its own auth rate limits (PENDING VERIFICATION of values) |
| 2. **`/api/drinks/*` 60/min per IP+domain (proposed)** | anyone can create an account, and drinks is the most-called function and spends TheCocktailDB quota. Console routes are `super_admin`-only and keep Blobs counters and budgets. **Lead to confirm** |

Requests without a valid token are rejected before any Claude, GitHub or TheCocktailDB call.

## 13. Threat model (owner: `security-expert`)

| # | Threat | Severity | Control | Test |
|---|---|---|---|---|
| T1 | Forged or tampered token | Critical | JWKS signature check in the function; `ES256`/`RS256` only; `iss`/`aud`/`exp`/`role` checks | ex. 01 |
| T2 | User makes themselves super_admin (metadata, header, direct SQL via API) | Critical | Role only from `profiles`; no write grants/policies; trigger ignores metadata; guard trigger | ex. 01 + 03 |
| T3 | Secret/service key leaks or gets used | Critical | Never created; CI grep + content flags for `sb_secret_`, `service_role` | CI |
| T4 | XSS steals the session from `localStorage` | High | Strict CSP, no untrusted HTML, no third-party scripts; Approve needs sign-in ≤ 5 min; optional MFA | E2E CSP check, code review |
| T5 | Stolen token used after logout | Medium | Short access-token lifetime (PENDING), local sign-out, re-sign-in for Approve; demote via SQL in an emergency (instant, because the role is read per request) | ex. 01 (demotion) |
| T6 | Cross-site request triggers Approve | High | Bearer header (not cookie) + `Sec-Fetch-Site` + `Origin` + `x-pb-console` | ex. 02 |
| T7 | OAuth redirect to an attacker or a preview build | High | Exact redirect allow-list; PKCE; separate preview project or tight preview pattern; no fork previews | manual config check |
| T8 | Account enumeration via sign-up/reset messages | Low | Same copy for known and unknown emails | E2E |
| T9 | Brute force / mass sign-up | Medium | Supabase Auth limits (PENDING); vision + drinks Netlify rules; Claude budget | config check |
| T10 | Supabase outage | Medium | Fail closed (503); cached recipes still work offline | ex. 01 |
| T11 | Profile row missing (trigger failure) | Low | 403 `no_profile`; trigger tested | ex. 01 + 03 |
| T12 | JWKS fetched on every cold start | Low | Cache per instance; refetch rate-limited | ex. 01 |

## Sources

* `@supabase/supabase-js` and `@supabase/auth-js` 2.119.2 source and JSDoc from the npm registry (read 2026-11-28): `createClient`, `flowType`, `storage`, `signUp`, `signInWithPassword`, `signInWithOAuth`, `resetPasswordForEmail`, `verifyOtp`, `reauthenticate`, `signOut`, `getClaims`, `getUser`, `JWKS_TTL`, `getAlgorithm`, `AMREntry`, `isNewApiKey`.
* PostgreSQL 16.15, run locally by `knowledge/supabase-auth-engineer/examples/03-profiles-rls/prove-rls.ts`.
* To read when unblocked: the URL list in `knowledge/supabase-auth-engineer/docs/00-sources-and-verification-status.md`.
