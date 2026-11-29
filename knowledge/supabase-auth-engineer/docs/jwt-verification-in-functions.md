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
2. Accept only `ES256`/`RS256` with a `kid` found in the project's JWKS; reject `none` and `HS*`. **The project must use asymmetric signing keys** (production uses ES256 / ECC P-256, one key in the JWKS, read from the public JWKS endpoint 2026-11-29; migrate/rotate/revoke and the 10-minute JWKS edge cache: https://supabase.com/docs/guides/auth/signing-keys, https://supabase.com/docs/guides/auth/jwts).
3. Check `exp`, `iss === SUPABASE_URL + "/auth/v1"`, `aud` includes `authenticated`, `role === "authenticated"`, `sub` is a UUID.
4. **Role = `public.profiles.role`**, read on every request with the caller's own token (`apikey: SUPABASE_PUBLISHABLE_KEY`, `Authorization: Bearer <token>`); RLS returns only their row. Never read a role from `user_metadata` (users can edit it via `updateUser({ data })`), `app_metadata` or any custom claim.
5. Fail closed: Supabase unreachable → 503, no row → 403.
6. Approve: `super_admin` **and** latest `amr` entry with method `password` or `oauth` at most 5 minutes old; no timestamps → re-auth. Optional `aal === "aal2"` once MFA is enrolled.

In production, supabase-js `getClaims(token)` (with `persistSession: false`, `autoRefreshToken: false` on the server) plus our extra checks is equivalent to the example's `verifyAccessToken` (inference). The examples avoid the dependency.

## Guards in the built code (2026-11-29)
Names in `src/shared/contracts/endpoints.ts`; implementation `netlify/functions/_shared/auth.ts`; tests `tests/unit/auth.test.ts`.
| Guard | Does |
|---|---|
| `requireUser` | token + profile; any role |
| `requireSuperAdmin` | `requireUser` + `super_admin` |
| `requireConsoleWrite` | request checks (`Sec-Fetch-Site`, `Origin`, `x-pb-console`) first, then `super_admin`; **no** recency needed (chat, reject) |
| `requireRecentSuperAdmin` | `requireConsoleWrite` + sign-in at most 5 minutes old (Approve) |
* Request checks run **before any Supabase call**; failure is **403 `csrf_failed`** (wrong method 405). A 403 `csrf_failed` is not "not allowed": the console client must not show the forbidden screen for it.
* Console functions answer only when `CONSOLE_ENABLED` is exactly `true` (checked before auth); Approve also needs `CONSOLE_APPROVE_ENABLED=true`.
* Other codes: 401 `reauth_required`, 403 `forbidden`/`no_profile`/`mfa_required`, 503 `auth_unavailable`.

## Verified 2026-11-29 (was pending)
Source: `docs/runbooks/supabase-setup.md` "Verification record".
* Google sign-in is recorded in `amr` as method `oauth`, password as `password` (https://supabase.com/docs/guides/auth/jwt-fields, https://supabase.com/docs/guides/auth/auth-mfa).
* `amr[].timestamp` survives token refresh: verified from Supabase Auth source (`CalculateAALAndAMR`; written only on sign-in and verification, never in `RefreshTokenGrant`). QA still confirms on the live project.
* Default access-token lifetime 1 hour; do not go below 5 minutes (https://supabase.com/docs/guides/auth/sessions).
