# Runbook: set up Supabase sign-in for Pocket Bartender

> Owner: `supabase-auth-engineer` (Juno). For: the **lead** (project owner), who does every step below in the
> Supabase, Google Cloud and Netlify dashboards. Agents never create projects, apply SQL or touch these dashboards.
> Decisions: D7, D8 (#4 sign-in scope, #6 roles, #7 Approve, #8 previews). Design: `docs/06-auth-and-roles.md`.
>
> **Verification status (2026-11-29).** Checked against the official docs (supabase.com, developers.google.com)
> and, where the docs are silent, the Supabase Auth server source (github.com/supabase/auth, `master`) and
> `@supabase/auth-js` 2.119.2. Each fact carries its source; the "Verification record" at the end lists what was
> verified and the one item that still needs a device test. Dashboard menu names change often: if a screen looks
> different, follow the intent of the step and tell Juno.

## Live status (production project, 2026-11-29)

| Item | State | How we know |
|---|---|---|
| Project created, Free plan | done (lead) | lead |
| Signing key | **ES256 (ECC P-256)**, one key in the JWKS | Juno read the public JWKS endpoint (read-only, no key) on 2026-11-29 |
| Email provider, Confirm email | **on** | lead; main session |
| Google provider | **on** (Google Cloud client set up by the lead) | lead |
| `0001_profiles.sql` | **applied** | main session verified (RLS on, one policy, `authenticated:SELECT`) |
| `super_admin` granted | see the §6 log in `docs/06-auth-and-roles.md` | lead records it |
| Advisor: `public.rls_auto_enable()` SECURITY DEFINER | **done**: `0002_lock_rls_auto_enable.sql` applied 2026-11-29 with the lead's approval; `ensure_rls` event trigger still enabled; Security Advisor shows no warnings (step 8) | main session (Supabase connector); check query in step 8 returns `f` |
| MFA (TOTP) for `super_admin` | later (lead's choice, D8 #7) | step 10b |
| Custom SMTP | not yet (built-in sender: 2 emails/hour) | step 4 |

**Never, at any step:** create, reveal, copy or store a Supabase **secret key** or **service-role key**. The
app uses only the project URL and the **publishable** key. The Google client secret is entered in the Supabase
dashboard and nowhere else. Never paste keys, emails or URLs with tokens into the repo, issues or chat.

Placeholders used below: `<project-ref>` (20 lowercase letters/digits, from the project URL),
`<preview-ref>`, `<support-email>`, `<owner-email>`. The live site is `https://my-bartender-21.netlify.app`.

## Overview

| # | Step | Where | Time |
|---|---|---|---|
| 1 | Create the production project | Supabase | 5 min |
| 2 | Create the preview project (D8 #8) | Supabase | 5 min |
| 3 | Switch to asymmetric JWT signing keys | Supabase (each project) | 5 min |
| 4 | Email sign-in, Confirm email, password length 8 | Supabase (each project) | 3 min |
| 5 | Email templates with `token_hash` links | Supabase (each project) | 5 min |
| 6 | Site URL and exact redirect URLs | Supabase (each project) | 3 min |
| 7 | Google OAuth client and provider | Google Cloud + Supabase | 15 min |
| 8 | Run the SQL migrations `0001`, `0002` | Supabase SQL editor (each project) | 3 min |
| 9 | Netlify environment variables, then redeploy | Netlify | 5 min |
| 10 | Sign up, then grant yourself `super_admin` | App + Supabase SQL editor | 5 min |
| 11 | Check that it all works | App, terminal | 10 min |

---

## 1. Create the production project

1. https://supabase.com/dashboard → **New project**. Organisation: yours. Name: `pocket-bartender`.
2. Database password: generate a strong one and keep it in your password manager. The app never uses it.
3. Region: the one closest to the Netlify Functions region (Netlify's default is US East, Ohio; pick
   **East US (Ohio)** if offered) (inference: fewer milliseconds on the per-request role check). Plan: Free.
4. Wait until the project is ready. Note the **project URL** `https://<project-ref>.supabase.co` (Project
   Settings → **Data API**; the keys are under Project Settings → **API Keys**).

Worked when: the dashboard shows the project as healthy.

## 2. Create the preview project (D8 #8)

Repeat step 1 with the name `pocket-bartender-preview`. Deploy Previews and `netlify dev` use this project, so
preview builds (which can run unreviewed code) never receive production sessions. Do steps 3–8 for **both**
projects; differences are called out.

Deploy Previews must also work with **no** Supabase variables at all: the app then shows "Sign-in isn't set up
yet" and functions answer `503 auth_not_configured`. So step 9 for previews is optional.

## 3. Asymmetric JWT signing keys (required)

Our functions verify tokens with the project's public keys (JWKS) and **refuse** tokens signed with a shared
secret (HS256). A project that still signs with the legacy JWT secret makes every protected function answer
`503 auth_not_configured`.

1. Project Settings → **JWT Keys** → **JWT Signing Keys** (dashboard path `settings/jwt`; source:
   https://supabase.com/docs/guides/auth/signing-keys).
2. If the current key is **Legacy JWT secret (HS256)**: click **Migrate JWT secret**. Supabase imports the legacy
   secret and creates a new asymmetric **standby** key. Then **Rotate keys** so the asymmetric key becomes the
   current key. ECC (P-256, ES256) or RSA (RS256) both work with our guard. (Production already signs with ES256:
   see "Live status".)
3. Keep the legacy secret under **Previously used** for at least the access-token lifetime plus 15 minutes (with
   the default 1 hour lifetime: 1 h 15 min, same page), then **revoke** it. Supabase's edge caches the JWKS for
   10 minutes and recommends waiting at least 20 minutes after creating a standby key or revoking a key
   (https://supabase.com/docs/guides/auth/jwts); our functions also cache it for 10 minutes.

Worked when (terminal, no key needed; the JWKS is public by design):
```bash
curl -s https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
```
shows `"keys": [ { … "alg": "ES256" … } ]` (or RS256). An empty `keys` list means step 2 isn't done.

Undo: a revoked or previously used key can be moved back to standby and rotated to again (signing-keys page),
but if the current key is a shared secret again the functions refuse every token.

## 4. Email sign-in settings

Authentication → **Sign In / Providers** (dashboard path `auth/providers`):

| Setting | Value | Why |
|---|---|---|
| Allow new users to sign up | **On** | Anyone may create an account (D7) |
| Allow anonymous sign-ins | **Off** | We don't use them; functions refuse anonymous tokens anyway |
| Email provider | **On** | |
| Confirm email | **On** | No session until the email is confirmed (source: package, `signUp` JSDoc) |
| Secure email change | On | |
| Secure password change | On | |
| Minimum password length | **8** | Matches the app's rule "Use at least 8 characters" (`src/auth/messages.ts` `MIN_PASSWORD_LENGTH`, Wren's copy). Set in the Email provider's password settings (https://supabase.com/docs/guides/auth/password-security) |
| Password requirements (character classes) | None | Length over complexity; keeps password managers happy (WCAG 3.3.8) |

Email sending: the built-in sender is "not meant for production", best-effort, and currently limited to **2 emails
per hour** for the whole project (https://supabase.com/docs/guides/auth/auth-smtp,
https://supabase.com/docs/guides/auth/rate-limits). **Before launch**, set up custom SMTP: Authentication →
**Emails → SMTP Settings**, sender `<support-email>` (it then starts at 30 emails/hour, adjustable under
Rate Limits). Until then expect "Too many tries" when testing sign-ups.

## 5. Email templates (token_hash links)

Why: on iPhone, links in Mail open in Safari, not in the installed app. The default links (`{{ .ConfirmationURL }}`)
send people through Supabase and back with a PKCE `?code=`, and that code can only be exchanged in the browser
that started the flow (auth-js keeps the code verifier there; elsewhere it fails with
`pkce_code_verifier_not_found`). Links with a `token_hash` work in any browser: our pages call
`verifyOtp({ token_hash, type })`. This is Supabase's own documented pattern for the PKCE flow
(https://supabase.com/docs/guides/auth/passwords, "PKCE flow" for sign-up and for password reset;
https://supabase.com/docs/guides/auth/auth-email-templates for `{{ .SiteURL }}` and `{{ .TokenHash }}`). The pages
still accept the default `?code=` links, so changing the templates is safe in any order.

Authentication → **Emails → Templates**. Replace only the link; keep the wording plain. Supabase's examples use
`type=email` for sign-up confirmation; `/auth/confirm` accepts `email`, `signup` and `email_change`.

**Confirm signup**: subject `Confirm your email for Pocket Bartender`, body:
```html
<h2>Confirm your email</h2>
<p>Tap the link to finish creating your Pocket Bartender account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email">Confirm my email</a></p>
<p>If you didn't sign up, you can ignore this email.</p>
```

**Reset password**: subject `Reset your Pocket Bartender password`, body:
```html
<h2>Reset your password</h2>
<p>Tap the link to set a new password.</p>
<p><a href="{{ .SiteURL }}/auth/reset?token_hash={{ .TokenHash }}&type=recovery">Set a new password</a></p>
<p>If you didn't ask for this, you can ignore this email. Your password hasn't changed.</p>
```

**Change email address** (not offered in the app yet; set it so the link lands somewhere sensible):
```html
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email_change">Confirm your new email</a></p>
```

Magic link and Invite: not used; leave them as they are.

The links use `{{ .SiteURL }}`, so they always go to the project's Site URL (step 6): production emails to the
live site, preview-project emails to the preview project's Site URL. (`{{ .RedirectTo }}` would also work, since
the app passes exactly `<origin>/auth/confirm` or `<origin>/auth/reset`; `{{ .SiteURL }}` is simpler and can't be
steered by whoever calls sign-up.)

Worked when: a sign-up email's link starts with `https://my-bartender-21.netlify.app/auth/confirm?token_hash=`.

## 6. Site URL and redirect URLs

Authentication → **URL Configuration**.

**Production project**

| Field | Value |
|---|---|
| Site URL | `https://my-bartender-21.netlify.app` |
| Redirect URLs (add each, exactly) | `https://my-bartender-21.netlify.app/auth/callback` |
| | `https://my-bartender-21.netlify.app/auth/confirm` |
| | `https://my-bartender-21.netlify.app/auth/reset` |

No wildcards (`/**`) and no localhost in the production project.

**Preview project**

| Field | Value |
|---|---|
| Site URL | `http://localhost:8888` (so preview-project emails open your local `netlify dev`) |
| Redirect URLs | `http://localhost:8888/auth/callback` |
| | `http://localhost:8888/auth/confirm` |
| | `http://localhost:8888/auth/reset` |
| | Deploy Previews (only if you set step 9's preview variables): `https://deploy-preview-*--my-bartender-21.netlify.app/auth/*` |

If you decide to use a **single** project after all: add the three localhost URLs to the production project
while developing and remove them before launch, and ask `netlify-engineer` to turn off Deploy Previews for
fork pull requests.

How Supabase checks redirect URLs (https://supabase.com/docs/guides/auth/redirect-urls; Supabase Auth source
`internal/utilities/request.go`, `IsRedirectURLValid`):
* Any URL on the **Site URL's own scheme, host and port** is accepted whatever its path; other URLs must match an
  allow-list entry. Entries are globs matched against the **full URL including the query** (only the fragment is
  ignored): `*` matches any run of characters except `.` and `/`, `**` matches anything. A URL that matches
  nothing falls back to the Site URL.
* So on production the three exact entries record intent (the Site URL origin already covers them); entries matter
  for every other origin (previews, localhost on another port).
* auth-js only adds `?sb_flow_id=` when the experimental `appendPkceFlowIdToRedirects` option is on (default off,
  auth-js 2.119.2 `lib/types.ts`). We don't turn it on, so redirect URLs stay exact.
* Deploy Preview entries can be tight instead of `/**`: `https://deploy-preview-*--my-bartender-21.netlify.app/auth/*`
  (one entry covers callback, confirm and reset; `*` can't cross a `/` or `.`).
* Loopback addresses (`127.0.0.1`, `::1`) are always accepted by the server (same source file). That only reaches
  the person's own device, and PKCE makes a stolen code useless without the verifier.

## 7. Continue with Google

**Google Cloud console → Google Auth Platform** (https://console.cloud.google.com/auth/overview; steps from
https://supabase.com/docs/guides/auth/social-login/auth-google):

1. Create or pick a project `pocket-bartender`.
2. **Branding**: app name `Pocket Bartender`, user support email `<support-email>`, developer contact
   `<support-email>`, app home page `https://my-bartender-21.netlify.app`, privacy policy link: the app's privacy
   page when it exists. Authorised domain: `supabase.co` (the redirect goes there). Brand verification (your name
   and logo instead of the Supabase project id on Google's screen) is a separate manual review under **Verification**.
3. **Data Access (Scopes)**: only `openid` (add it by hand), `.../auth/userinfo.email` and
   `.../auth/userinfo.profile` (added by default). Nothing else: extra sensitive scopes trigger Google's review.
4. **Audience**: user type **External**; publish the app (In production) so anyone can sign in.
5. **Clients → Create client → Web application**, name `Pocket Bartender (Supabase)`.
   * Authorised JavaScript origins: none needed (the sign-in is a full-page redirect).
   * **Authorised redirect URIs**: `https://<project-ref>.supabase.co/auth/v1/callback`, and for the preview
     project also `https://<preview-ref>.supabase.co/auth/v1/callback` (or make a second client).
6. Copy the **Client ID** and **Client secret** straight into the next step. Don't save them anywhere else.

**Supabase** → Authentication → **Sign In / Providers → Google**: **Enable**, paste Client ID and Client secret,
**Save**. (The callback URL shown there must equal the redirect URI from 5.) "Skip nonce check": **off** (Supabase's guide only
turns it on for native iOS sign-in, which we don't use).

Worked when: in the app, **Continue with Google** shows Google's account picker with "Pocket Bartender", and you
come back to `/auth/callback` and then to the screen you started from.

Undo: disable the provider in Supabase; delete the client in Google Cloud.

## 8. Run the SQL migration

For each project: **SQL Editor → New query** → paste the whole of `supabase/migrations/0001_profiles.sql` from
the repo → **Run**. It creates `public.profiles` (role `user` | `super_admin`, default `user`), turns on row level
security with one read-own-row policy, gives the API roles SELECT only, adds the sign-up trigger (copies only the
user id, never metadata) and the role guard trigger. It was proven on PostgreSQL 16 by `tests/sql/prove-rls.ts`.

If anyone signed up **before** you ran it, give them profiles too (role stays `user`):
```sql
-- backfill-profiles
insert into public.profiles (id) select id from auth.users on conflict (id) do nothing;
```

Worked when this returns `t | 1 | authenticated:SELECT`:
```sql
-- check-profiles
select
  (select relrowsecurity from pg_class where oid = 'public.profiles'::regclass) as rls_on,
  (select count(*) from pg_policies where schemaname = 'public' and tablename = 'profiles') as policies,
  (select string_agg(grantee || ':' || privilege_type, ',') from information_schema.role_table_grants
     where table_schema = 'public' and table_name = 'profiles' and grantee in ('anon', 'authenticated')) as api_grants;
```

Also check the dashboard's **Advisors → Security Advisor** shows no warning for `profiles`.

**`public.rls_auto_enable()`: done in production with `0002`.** Projects can have a pre-existing
`SECURITY DEFINER` function `public.rls_auto_enable()` that `0001` did not create. It backs the event trigger
`ensure_rls`, which turns on row level security for new tables (Supabase's "auto enable Row Level Security"
example, https://supabase.com/docs/guides/database/postgres/event-triggers). The Security Advisor flagged it under
lints 0028/0029 ("anon / authenticated security definer function executable"). The lead chose to keep the trigger
and remove the execute right the API roles don't need: `supabase/migrations/0002_lock_rls_auto_enable.sql`
(`revoke execute … from public, anon, authenticated`) was applied to production on 2026-11-29 with the lead's
approval. The `ensure_rls` event trigger stays **enabled** (PostgreSQL doesn't check EXECUTE when an event trigger
fires; `tests/sql/prove-rls.ts` proves new tables still get RLS after the revoke), and the Security Advisor shows
no warnings.

**Any other project (the preview project in step 2, or a new one):** after `0001`, paste
`supabase/migrations/0002_lock_rls_auto_enable.sql` → **Run**. If the project has no `public.rls_auto_enable()`
function, the revoke fails with "function … does not exist": that's fine, skip it (nothing to lock).
Worked when this returns `f`:
```sql
-- check-rls-auto-enable
select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute');
```
Then **Advisors → Security Advisor → Refresh** shows no warnings.

Undo `0002` (brings the advisor warning back; only if the lead asks):
`grant execute on function public.rls_auto_enable() to public;`

Undo `0001` (deletes every role, including your super_admin):
```sql
drop trigger if exists on_auth_user_created on auth.users;
drop table if exists public.profiles;
drop function if exists public.handle_new_user();
drop function if exists public.protect_profile_role();
```

## 9. Netlify environment variables

Netlify → Site configuration → **Environment variables** → Add. These values are **public** (the publishable
key is designed for browsers), so leave "Contains secret values" **off**. Copy the publishable key from Supabase
Project Settings → **API Keys** → **Publishable key** (starts `sb_publishable_`). Do **not** reveal or copy the
secret key on that page.

| Key | Value | Scopes | Production context | Deploy Preview / Branch deploy context |
|---|---|---|---|---|
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` (no trailing slash) | Builds, Functions | production project | preview project URL, or leave unset |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | Builds, Functions | production project | preview project key, or leave unset |
| `VITE_SUPABASE_URL` | same value as `SUPABASE_URL` | Builds | production project | same as above |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | same value as `SUPABASE_PUBLISHABLE_KEY` | Builds | production project | same as above |

* `SUPABASE_*` are read by every function (`netlify/functions/_shared/auth.ts`) and by the build's CSP script
  (`scripts/write-csp.mjs`, which writes the exact origin into `connect-src` and fails if the two URLs differ).
* `VITE_*` are compiled into the browser bundle (`src/lib/supabase.ts`). Vite only exposes `VITE_` variables.
* **Never** add `SUPABASE_SECRET_KEY`, a service-role key, `CONSOLE_PASSWORD_HASH` or `SESSION_SECRET`.
* Local dev: `netlify dev` reads the site's variables when the CLI is linked; never commit a `.env` file.

Then **Deploys → Trigger deploy → Deploy site**: changed variables only apply to a new deploy.

Worked when: the deployed site's sign-in sheet shows Google and email fields (not "Sign-in isn't set up yet"), and
the response header `Content-Security-Policy` contains `connect-src 'self' https://<project-ref>.supabase.co`.

## 10. Grant yourself `super_admin` (owner only)

1. In the app: **Settings → Sign in or create account**. Create your account with `<owner-email>` and confirm the
   email, or use Continue with Google.
2. Supabase → **SQL Editor → New query** → paste the block below, replace `OWNER_EMAIL_PLACEHOLDER` with your
   sign-in email **in the editor only** (never save it to the repo) → **Run**. It must report **`UPDATE 1`**.
   `UPDATE 0` means the email is wrong or not confirmed yet (open the confirmation link first; Google accounts are
   confirmed already). The grant only works for a confirmed email (D8 follow-up), so nobody can claim the owner's
   address before the owner has proved they hold it. The SQL editor runs as the `postgres` role, which owns the
   table; the app's API roles (`anon`, `authenticated`) never do.
   ```sql
   -- grant-super-admin
   update public.profiles
   set role = 'super_admin'
   where id = (
     select id from auth.users
     where email = 'OWNER_EMAIL_PLACEHOLDER'
       and email_confirmed_at is not null
   );
   ```
3. In the app, open **Settings**: the **Agents** row appears (the server answered 200 for
   `GET /api/console/agents`). No sign-out needed: the role is read on every request.
4. Record it in `docs/06-auth-and-roles.md` §6 log table: date, "granted super_admin", reason, "lead". No email
   addresses.

To remove it (instant, also the emergency stop for a stolen session):
```sql
-- remove-super-admin
update public.profiles
set role = 'user'
where id = (select id from auth.users where email = 'OWNER_EMAIL_PLACEHOLDER');
```

Nobody else can do this: no app screen, endpoint, function or agent can change a role (the API roles have no
UPDATE grant, and a trigger blocks role changes from them even if one is added by mistake).

Account deletion (D8 #12): Authentication → **Users** → the user → **Delete user**. The profile row is deleted
with it (`on delete cascade`).

## 10b. Optional: TOTP two-step sign-in for the owner (recommended, D8 #7)

**Status: later (lead's choice, 2026-11-29).** Nothing to do now; the steps below are for when the lead asks.

D8 #7 makes MFA for `super_admin` recommended, not required. Supabase supports app-authenticator (TOTP) MFA
(https://supabase.com/docs/guides/auth/auth-mfa, https://supabase.com/docs/guides/auth/auth-mfa/totp): after a
verified TOTP step the access token carries `aal: "aal2"` and an `amr` entry with method `totp`.

1. Supabase → Authentication → **Multi-Factor** (dashboard path `auth/mfa`): check that **TOTP** enrollment and
   verification are enabled.
2. The app has no enrolment screen yet. When the lead wants this, ask Juno to add "Set up two-step sign-in"
   (Enroll → QR code → Verify) to Settings and a TOTP step to the sign-in sheet.
3. Then require it for Approve: the Approve function passes `requireAal2: true` to `requireRecentSuperAdmin`
   (already supported and tested: `403 mfa_required`). That is a change in `netlify/`, so it goes through a normal
   session with the lead's approval.

Undo: set `requireAal2` back to `false`; unenrolling a factor drops the session to `aal1` at the next refresh.

## 11. Check that it all works

| Check | How | Expected |
|---|---|---|
| JWKS | `curl -s https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` | one or more ES256/RS256 keys |
| Sign up | Create an account with a second email you own | "Check your email"; link opens `/auth/confirm` and says "Email confirmed" |
| Same copy for existing emails | Sign up again with the same email | the same "Check your email" screen |
| Sign in | Email + password | sheet closes |
| Wrong password | | "That email and password don't match…" |
| Reset | Forgot password → link → `/auth/reset` | "Set a new password", then "Password changed" |
| Google | Continue with Google | back on the screen you started from, signed in |
| Clean URLs | After each landing page | address bar has no `code`, `token_hash` or tokens |
| Not owner | Second account → `/console` | "This area is only for the app owner." |
| Owner | Your account → `/console` | Agents page loads |
| Approve step-up | Wait 6 minutes after sign-in, Approve a proposal | "Confirm it's you" sheet, then Approve runs once |
| amr survives refresh (QA confirms) | Stay signed in > 1 hour (token refresh), then Approve | still asks to confirm: refresh keeps the original sign-in time (verification record) |
| Google `amr` method (QA confirms) | Sign in with Google, Approve within 5 minutes | no re-auth sheet (method `oauth`, docs) |

If something fails: Supabase → **Logs → Auth** shows the reason (never paste those logs into the repo; they
contain emails). Functions answer with `{ "error": { "code": … } }`: `auth_not_configured` = step 3 or 9,
`invalid_token` = wrong project URL or key in step 9, `no_profile` = step 8 (run the backfill).

## Verification record

| Claim | Status | Source (read 2026-11-29) |
|---|---|---|
| Google sign-in is recorded in `amr` as method `oauth`; password as `password` | verified | https://supabase.com/docs/guides/auth/jwt-fields ("Authentication methods"), https://supabase.com/docs/guides/auth/auth-mfa (FAQ) |
| `amr` timestamps survive token refresh | verified from source | `amr[].timestamp` = `mfa_amr_claims.updated_at` (`internal/models/sessions.go` `CalculateAALAndAMR`), written only by `AddClaimToSession`, which runs on sign-in and verification (`internal/tokens/service.go` `IssueRefreshToken`, `internal/api/token.go`), never in `RefreshTokenGrant`. The docs only say `amr` lists "methods the user has used so far". QA still confirms on the live project (step 11) |
| `verifyOtp({ token_hash, type })` works for PKCE-flow email links, in any browser | verified | https://supabase.com/docs/guides/auth/passwords ("PKCE flow", sign-up and reset) |
| A PKCE `?code=` email link opened in another browser fails, though Supabase confirmed the email before redirecting | verified from source | auth-js `AuthPKCECodeVerifierMissingError` (`pkce_code_verifier_not_found`); Supabase Auth `internal/api/verify.go` (`signupVerify` confirms before the PKCE redirect). The app still doesn't claim "confirmed" then: it says the link opened in another browser and asks the person to sign in |
| `sb_flow_id` in redirects | verified: not added (opt-in, default off) | auth-js 2.119.2 `lib/types.ts` `appendPkceFlowIdToRedirects` |
| Allow-list matching, wildcards, Site URL origin always allowed | verified | https://supabase.com/docs/guides/auth/redirect-urls; Supabase Auth `internal/utilities/request.go` |
| Template variables `{{ .SiteURL }}`, `{{ .TokenHash }}` | verified | https://supabase.com/docs/guides/auth/auth-email-templates |
| Default access-token lifetime 1 hour; don't go below 5 minutes | verified | https://supabase.com/docs/guides/auth/sessions |
| JWT signing keys: migrate, rotate, revoke; JWKS edge cache 10 min | verified | https://supabase.com/docs/guides/auth/signing-keys, https://supabase.com/docs/guides/auth/jwts |
| Built-in email: 2 emails/hour, not for production | verified | https://supabase.com/docs/guides/auth/auth-smtp, https://supabase.com/docs/guides/auth/rate-limits |
| New `public` tables can get every privilege for `anon`/`authenticated` (why `0001` revokes) | verified | https://supabase.com/docs/guides/database/postgres/row-level-security ("Grants and policies") |
| `(select auth.uid())` in policies | verified (Supabase's own examples) | same page |
| Google: Google Auth Platform menus, scopes, redirect URI = project `/auth/v1/callback` | verified | https://supabase.com/docs/guides/auth/social-login/auth-google |
| SQL editor runs as `postgres` (table owner) | inference, consistent with the grant working on the live project | — |
| Google sign-in from an installed iOS PWA returns to the PWA or to Safari | **unverified**: device test for `qa-engineer` | — |

Also used: `@supabase/auth-js` 2.119.2 (`src/GoTrueClient.ts`, `src/lib/types.ts`, `src/lib/helpers.ts`,
`src/lib/errors.ts`) in `node_modules`; Supabase Auth server source (github.com/supabase/auth, `master`, files named
above); PostgreSQL 16 proof `tests/sql/prove-rls.ts`.
