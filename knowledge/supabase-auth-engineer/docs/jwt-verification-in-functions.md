# Verifying the Supabase access token in Netlify Functions

Source: `@supabase/auth-js` **2.119.2** `src/GoTrueClient.ts` (`getClaims`, `getUser`, `fetchJwk`), `src/lib/helpers.ts` (`getAlgorithm`), `src/lib/constants.ts`, `src/lib/types.ts` (read 2026-11-28 from the npm registry). Proven by `../examples/01-verify-jwt-and-role.ts` and `../examples/02-approve-step-up.ts`.

## What the library does (source: package)
* `getClaims(jwt)`: "Extracts the JWT claims present in the access token by first verifying the JWT against the server's JSON Web Key Set endpoint `/.well-known/jwks.json`… Prefer this method over getUser which always sends a request to the Auth server for each JWT."
* "If the project is not using an asymmetric JWT signing key (like ECC or RSA) it always sends a request to the Auth server (similar to getUser)". Symmetric (`HS*`) tokens fall back to `getUser(token)`.
* JWKS URL: `${url}/.well-known/jwks.json` on the auth URL, i.e. `<SUPABASE_URL>/auth/v1/.well-known/jwks.json`. Cached in memory for `JWKS_TTL = 10 * 60 * 1000` (10 minutes). "If your environment is ephemeral, such as a Lambda function… a network request will be sent for each new invocation."
* Supported asymmetric algorithms in `getAlgorithm`: **RS256** (RSASSA-PKCS1-v1_5, SHA-256) and **ES256** (ECDSA P-256, SHA-256).
* `getClaims` checks the signature and `exp` (unless `allowExpired`). It does **not** check `iss`, `aud` or `role`: our wrapper does.
* `getUser(jwt)`: "performs a network request to the Supabase Auth server, so the returned value is authentic and can be used to base authorization rules on… `getSession` is insecure on the server."
* `signOut`: the access token "will still be valid until it expires". So a stolen access token works until `exp` even after logout.
* Example claims (getClaims JSDoc): `aal`, `amr: [{ method: "email", timestamp }]`, `aud: "authenticated"`, `exp`, `iat`, `iss: "https://project-id.supabase.co/auth/v1"`, `role: "authenticated"`, `session_id`, `sub`, `app_metadata`, `user_metadata`. Header: `alg`, `typ`, `kid`.
* `amr` "Supports both RFC-8176 compliant format (string[]) and detailed format (AMREntry[])"; `AMREntry.timestamp` is "when the method was successfully used… seconds since… UNIX epoch".

## Our rules (proven locally)
1. Token only from `Authorization: Bearer`; never from a cookie, query string or body.
2. Accept only `ES256`/`RS256` with a `kid` found in the project's JWKS; reject `none` and `HS*`. **The project must use asymmetric signing keys** (PENDING VERIFICATION: dashboard setting name and whether new projects default to it).
3. Check `exp`, `iss === SUPABASE_URL + "/auth/v1"`, `aud` includes `authenticated`, `role === "authenticated"`, `sub` is a UUID.
4. **Role = `public.profiles.role`**, read on every request with the caller's own token (`apikey: SUPABASE_PUBLISHABLE_KEY`, `Authorization: Bearer <token>`); RLS returns only their row. Never read a role from `user_metadata` (users can edit it, PENDING VERIFICATION of exact rules), `app_metadata` or any custom claim.
5. Fail closed: Supabase unreachable → 503, no row → 403.
6. Approve: `super_admin` **and** latest `amr` entry with method `password` or `oauth` at most 5 minutes old; no timestamps → re-auth. Optional `aal === "aal2"` once MFA is enrolled.

In production, supabase-js `getClaims(token)` (with `persistSession: false`, `autoRefreshToken: false` on the server) plus our extra checks is equivalent to the example's `verifyAccessToken` (inference). The examples avoid the dependency.

## PENDING VERIFICATION (supabase.com blocked)
* Whether `amr[].timestamp` keeps the original sign-in time across token refreshes (our step-up relies on it; QA must confirm on a real project, see `docs/05-testing-and-accessibility.md`).
* The `method` value Supabase writes for Google sign-in (we accept `oauth`; confirm).
* Default access-token lifetime (believed 1 hour) and whether it can be lowered on the Free plan.
