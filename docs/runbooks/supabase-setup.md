# Runbook: set up Supabase sign-in for Pocket Bartender

> Owner: `supabase-auth-engineer` (Juno). For: the **lead** (project owner), who does every step below in the
> Supabase, Google Cloud and Netlify dashboards. Agents never create projects, apply SQL or touch these dashboards.
> Decisions: D7, D8 (#4 sign-in scope, #6 roles, #7 Approve, #8 previews). Design: `docs/06-auth-and-roles.md`.
>
> **Verification status.** supabase.com and developers.google.com could not be read when this was written
> (2026-11-28). Dashboard menu names and Supabase defaults marked **PENDING VERIFICATION** are the team's best
> knowledge; if a screen looks different, follow the intent of the step and tell Juno so the runbook gets fixed.
> Facts marked **(source: package)** come from the `@supabase/auth-js` 2.119.2 source in `node_modules`.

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
| 8 | Run the SQL migration | Supabase SQL editor (each project) | 2 min |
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
   Settings → **Data API** or **API**, PENDING VERIFICATION of the menu name).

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

1. Project Settings → **JWT Keys** (PENDING VERIFICATION: may be called "JWT signing keys").
2. If the current key is **Legacy JWT secret (HS256)**: choose **Migrate JWT secret**, then create a standby key of
   type **ECC (P-256)** (ES256; RSA (RS256) also works), then **Rotate keys** so the ECC key is the current key.
   New projects may already use an ECC key (PENDING VERIFICATION of the default).
3. Leave the legacy secret as "previously used" for at least one access-token lifetime (default believed to be
   1 hour, PENDING VERIFICATION), then **revoke** it.

Worked when (terminal, no key needed; the JWKS is public by design):
```bash
curl -s https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json
```
shows `"keys": [ { … "alg": "ES256" … } ]` (or RS256). An empty `keys` list means step 2 isn't done.

Undo: you can rotate back in the same screen, but the functions will then refuse every token.

## 4. Email sign-in settings

Authentication → **Sign In / Providers** (PENDING VERIFICATION; older dashboards: Authentication → Providers):

| Setting | Value | Why |
|---|---|---|
| Allow new users to sign up | **On** | Anyone may create an account (D7) |
| Allow anonymous sign-ins | **Off** | We don't use them; functions refuse anonymous tokens anyway |
| Email provider | **On** | |
| Confirm email | **On** | No session until the email is confirmed (source: package, `signUp` JSDoc) |
| Secure email change | On | |
| Secure password change | On | |
| Minimum password length | **8** | Matches the app's rule "Use at least 8 characters" (`src/auth/messages.ts` `MIN_PASSWORD_LENGTH`, Wren's copy). Location PENDING VERIFICATION: under Email provider settings, or Authentication → **Policies / Attack Protection → Password requirements** |
| Password requirements (character classes) | None | Length over complexity; keeps password managers happy (WCAG 3.3.8) |

Email sending: the built-in sender is for testing and is heavily rate-limited (PENDING VERIFICATION of the
numbers). **Before launch**, set up custom SMTP: Authentication → **Emails → SMTP Settings**, sender
`<support-email>`. Until then expect "Too many tries" when testing sign-ups quickly.

## 5. Email templates (token_hash links)

Why: on iPhone, links in Mail open in Safari, not in the installed app. The default PKCE links need a secret
stored in the browser that started sign-up, so they fail there. Links with a `token_hash` work in any browser:
our pages call `verifyOtp({ token_hash, type })` (source: package, `verifyOtp` JSDoc mentions `TokenHash` in
email templates). The pages also still accept the default `?code=` links, so changing the templates is safe to
do in any order.

Authentication → **Emails → Templates** (PENDING VERIFICATION of the menu name). Replace only the link; keep the
wording plain.

**Confirm signup**: subject `Confirm your email for Pocket Bartender`, body:
```html
<h2>Confirm your email</h2>
<p>Tap the link to finish creating your Pocket Bartender account.</p>
<p><a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=signup">Confirm my email</a></p>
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
live site, preview-project emails to the preview project's Site URL. (`{{ .RedirectTo }}` isn't used because
auth-js 2.119.2 appends its own `sb_flow_id` query parameter to the redirect URL (source: package,
`appendFlowIdToRedirectTo`), which would break a hand-built query string.)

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
| | Deploy Previews (only if you set step 9's preview variables): `https://deploy-preview-*--my-bartender-21.netlify.app/auth/callback`, and the same for `/auth/confirm` and `/auth/reset` (wildcard syntax PENDING VERIFICATION) |

If you decide to use a **single** project after all: add the three localhost URLs to the production project
while developing and remove them before launch, and ask `netlify-engineer` to turn off Deploy Previews for
fork pull requests.

Query strings: the app's redirect URLs are exactly the ones above, but auth-js adds `?sb_flow_id=…` to them
(source: package). Supabase is expected to match the allow-list on the URL without the query (inference,
PENDING VERIFICATION). If Google sign-in comes back to the home page instead of `/auth/callback`, tell Juno.

## 7. Continue with Google

**Google Cloud console** (https://console.cloud.google.com, PENDING VERIFICATION of menu names; Google has
renamed this area "Google Auth Platform"):

1. Create or pick a project `pocket-bartender`.
2. **OAuth consent screen / Branding**: User type **External**. App name `Pocket Bartender`, user support email
   `<support-email>`, developer contact `<support-email>`. App home page `https://my-bartender-21.netlify.app`,
   privacy policy link: the app's privacy page when it exists. Authorised domain: `supabase.co` (the redirect
   goes there).
3. **Data access / Scopes**: only `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Nothing else.
4. **Audience**: publish the app (In production) so anyone can sign in; basic scopes don't need Google's review
   (PENDING VERIFICATION).
5. **Clients → Create client → Web application**, name `Pocket Bartender (Supabase)`.
   * Authorised JavaScript origins: none needed (the sign-in is a full-page redirect).
   * Authorised redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`, and for the preview
     project also `https://<preview-ref>.supabase.co/auth/v1/callback` (or make a second client).
6. Copy the **Client ID** and **Client secret** straight into the next step. Don't save them anywhere else.

**Supabase** → Authentication → **Sign In / Providers → Google**: **Enable**, paste Client ID and Client secret,
**Save**. (The callback URL shown there must equal the redirect URI from 5.) "Skip nonce check": off.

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

Also check the dashboard's **Advisors → Security** shows no warning for `profiles` (PENDING VERIFICATION of name).

Undo (deletes every role, including your super_admin):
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
   sign-in email **in the editor only** (never save it to the repo) → **Run**. It should say `UPDATE 1`.
   The SQL editor runs as the database owner, which the app's API roles never are (PENDING VERIFICATION).
   ```sql
   -- grant-super-admin
   update public.profiles
   set role = 'super_admin'
   where id = (select id from auth.users where email = 'OWNER_EMAIL_PLACEHOLDER');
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
| amr survives refresh (QA, PENDING) | Stay signed in > 1 hour (token refresh), then Approve | still asks to confirm (sign-in time kept from the original sign-in, not the refresh) |
| Google `amr` method (QA, PENDING) | Sign in with Google, Approve within 5 minutes | no re-auth sheet (the method is `oauth`) |

If something fails: Supabase → **Logs → Auth** shows the reason (never paste those logs into the repo; they
contain emails). Functions answer with `{ "error": { "code": … } }`: `auth_not_configured` = step 3 or 9,
`invalid_token` = wrong project URL or key in step 9, `no_profile` = step 8 (run the backfill).

## PENDING VERIFICATION (to check when supabase.com and developers.google.com can be read)

* Dashboard menu names in steps 3–8 and the location of "Minimum password length".
* Whether new projects already sign with an ECC key; the default access-token lifetime.
* Template variables `{{ .SiteURL }}` and `{{ .TokenHash }}`, and whether `verifyOtp` accepts PKCE-flow token
  hashes (prefixed `pkce_`) from these templates. If it doesn't, the pages fall back to "link expired" and QA
  must report it; the default `?code=` links still work in the browser that signed up.
* Redirect allow-list matching with the `sb_flow_id` query parameter and the Deploy Preview wildcard syntax.
* Built-in email rate limits on the Free plan; Google's publishing rules for basic scopes.
* That the SQL editor runs as the database owner (`postgres`).

Sources: `@supabase/auth-js` 2.119.2 (`src/GoTrueClient.ts`, `src/lib/types.ts`, `src/lib/helpers.ts`,
`src/lib/constants.ts`) read from `node_modules` on 2026-11-28; `knowledge/supabase-auth-engineer/docs/`;
PostgreSQL 16 proof `tests/sql/prove-rls.ts`.
