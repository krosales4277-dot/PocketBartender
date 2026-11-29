# Browser auth client (auth-js, not supabase-js)

**Built (D8 follow-up, 2026-11-28/29):** the browser uses `AuthClient` from `@supabase/auth-js`, created once in `src/lib/supabase.ts`; `@supabase/supabase-js` is **removed** because its bundle contains the literal `sb_secret_` (it would trip the secret grep). The method names and behaviour below are the same, they live on `AuthClient` (`auth.signUp` becomes `client.signUp`, and so on). Read the sections below with that in mind.

Source: `@supabase/supabase-js` and `@supabase/auth-js` **2.119.2** from the npm registry, files `README.md`, `src/SupabaseClient.ts`, `src/lib/fetch.ts`, `src/GoTrueClient.ts`, `src/lib/types.ts`, `src/lib/constants.ts` (read 2026-11-28). The supabase.com reference pages were blocked; see `00-sources-and-verification-status.md`.

## Creating the client (source: package)
* README: `const supabase = createClient('https://xyzcompany.supabase.co', 'your-publishable-key')`. We pass `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (build-time public values, never a secret).
* New-format API keys are recognised by prefix: `isNewApiKey = key.startsWith('sb_publishable_') || key.startsWith('sb_secret_')` (`src/lib/fetch.ts`). **`sb_secret_` must never appear in our repo, bundle or Netlify env** (CI grep).
* Every request carries `apikey: <key>`; the `Authorization` header carries the user's session token when there is one (`fetchWithAuth`, `src/lib/fetch.ts`). Auth lives at `<url>/auth/v1`, the database API at `<url>/rest/v1` (`SupabaseClient.ts`).
* Auth defaults (`GoTrueClient.ts` `DEFAULT_OPTIONS`): `autoRefreshToken: true`, `persistSession: true`, `detectSessionInUrl: true`, **`flowType: 'implicit'`**. Types: "If set to 'pkce' PKCE flow. Defaults to the 'implicit' flow otherwise"; `storage`: "Provide your own local storage implementation to use instead of the browser's local storage." → the session (access + refresh token) is in **`localStorage`** by default.
* Our choice (see `docs/06-auth-and-roles.md`): `createClient(url, publishableKey, { auth: { flowType: 'pkce' } })`, default `localStorage`.

## Methods we use (quotes from JSDoc, source: package)
| Need | Call | What the source says |
|---|---|---|
| Sign up | `auth.signUp({ email, password, options: { emailRedirectTo } })` | "By default, the user needs to verify their email address before logging in." "If **Confirm email** is enabled, a `user` is returned but `session` is null." Confirmation redirects "to the `SITE_URL` by default". For an existing confirmed user with confirm-email on, "an obfuscated/fake user object is returned" (don't leak account existence). |
| Log in | `auth.signInWithPassword({ email, password })` | Branch on `error.code` such as `'invalid_credentials'`, `'email_not_confirmed'`. |
| Google | `auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })` | "It works by redirecting your application to the provider's authorization screen, before bringing back the user to your app." `redirectTo` "defaults to the `SITE_URL`". "This method supports the PKCE flow." |
| Forgot password | `auth.resetPasswordForEmail(email, { redirectTo })` | "only sends a password reset link"; "A `PASSWORD_RECOVERY` event will be emitted when the password recovery link is clicked"; then "prompt them for a new password and call `updateUser()`". |
| Set new password | `auth.updateUser({ password })` | Used after `PASSWORD_RECOVERY`. |
| Log out | `auth.signOut({ scope: 'local' })` | "the default `scope` is `'global'`. This signs the user out of **every device**". "the access token JWT will be valid until it's expired… This does not revoke the JWT". |
| Email links on another browser | `auth.verifyOtp({ token_hash, type })` | Supported verification by token hash (JSDoc example `verifyOtp({ token_hash: tokenHash, type: 'email'})`). |
| Who is signed in (browser) | `auth.getSession()` | Fine in the browser for UI; **never** trusted by Functions. |

## `reauthenticate()` is not our Approve step-up (source: package)
"Sends a reauthentication OTP to the user's email or phone number… used together with `updateUser()` when a user's password needs to be updated." The nonce is consumed by `updateUser`, so a Function can't check it. Approve uses a **recent sign-in** (the `amr` timestamp) instead: see `jwt-verification-in-functions.md` and `../examples/02-approve-step-up.ts`.

## Verified 2026-11-29 (was pending)
Source: `docs/runbooks/supabase-setup.md` "Verification record".
* PKCE email links: the code verifier lives in the browser that started the flow, so a `?code=` link opened in another browser (iPhone Mail opens Safari, not the installed PWA) fails with `pkce_code_verifier_not_found`. Mitigation built: email templates link with `token_hash` and the page calls `verifyOtp({ token_hash, type })`, which works in any browser (https://supabase.com/docs/guides/auth/passwords).
* **Still unverified:** whether Google sign-in from an installed iOS PWA returns to the PWA or to Safari (device test for `qa-engineer`).
* The exact `localStorage` key is not needed by our code; do not depend on it.
