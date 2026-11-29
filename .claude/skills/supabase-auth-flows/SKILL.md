---
name: supabase-auth-flows
description: "Pocket Bartender's sign-in flows with Supabase Auth in the PWA: `AuthClient` (auth-js) setup (project URL + publishable key, PKCE), sign up with email confirmation, log in, log out, forgot/reset password, Continue with Google, redirect URLs, session storage, and sending the access token to /api/*. Use when building or reviewing any sign-in screen or client auth code."
metadata:
  roster-id: S34
  owner: supabase-auth-engineer
---

# Supabase Auth flows (browser)

Decision D7. Design: `docs/06-auth-and-roles.md`; screens and copy: `docs/design/auth-flows.md`. Notes: `knowledge/supabase-auth-engineer/docs/`.

## Client
- `new AuthClient({ url: SUPABASE_URL + "/auth/v1", headers: { apikey: SUPABASE_PUBLISHABLE_KEY }, flowType: "pkce", … })` from `@supabase/auth-js`, created once (check the exact options in `src/lib/supabase.ts`; `@supabase/supabase-js` is removed because its bundle contains `sb_secret_`) in `src/lib/supabase.ts`. Both values are public build-time config (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`). **Never** a secret key: anything starting `sb_secret_`, or a `service_role` key, must not exist in the repo, bundle or Netlify env.
- Session = auth-js default `localStorage` (access + refresh token). This makes XSS the main risk, so: strict CSP, no `innerHTML` with untrusted text, no third-party scripts.
- Every `/api/*` call sends `Authorization: Bearer <session.access_token>` (from `getSession()`, which refreshes the token). Never send tokens in URLs. 401 means sign in again; 403 means no access.

## Flows
| Flow | Call | Notes |
|---|---|---|
| Sign up | `signUp({ email, password, options: { emailRedirectTo: origin + "/auth/confirm" } })` | Confirm email ON: `session` is null until confirmed. Same message whether or not the email exists |
| Log in | `signInWithPassword({ email, password })` | Branch on `error.code` (`invalid_credentials`, `email_not_confirmed`), show generic copy |
| Google | `signInWithOAuth({ provider: "google", options: { redirectTo: origin + "/auth/callback" } })` | Scopes: default only. No provider tokens stored |
| Forgot | `resetPasswordForEmail(email, { redirectTo: origin + "/auth/reset" })` | Always "If an account exists, we've sent a link" |
| Reset | on `PASSWORD_RECOVERY`, or after `verifyOtp({ token_hash, type: "recovery" })` → `updateUser({ password })` | |
| Log out | `signOut({ scope: "local" })`, then clear in-memory console state | Default scope is global (all devices) |
| Approve re-auth | 401 `reauth_required` → sign-in sheet (password or Google) → retry Approve once | `reauthenticate()` is NOT this (it's for password change) |

- Redirect paths are exact and allow-listed in Supabase: `/auth/callback`, `/auth/confirm`, `/auth/reset`.
- Email links may open outside the installed PWA (iPhone Mail → Safari): use `token_hash` + `verifyOtp` pages (PENDING VERIFICATION, see knowledge notes).
- Accessibility (WCAG 3.3.8): `autocomplete="email"`, `"current-password"` / `"new-password"`, paste allowed, show-password toggle, no CAPTCHA puzzle.
- The service worker never caches `/auth/*` pages' data or any Supabase response.
