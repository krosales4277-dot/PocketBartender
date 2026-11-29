---
name: supabase-jwt-in-functions
description: "Check the Supabase access token and the caller's role in every Pocket Bartender Netlify Function: Bearer token only, JWKS signature check (ES256/RS256, like getClaims), iss/aud/exp, role read from profiles under RLS, route-role matrix, Approve step-up (recent sign-in), guard names, fail-closed errors. Use when writing or reviewing any function or the console's server code."
metadata:
  roster-id: S36
  owner: supabase-auth-engineer
---

# Supabase JWT and roles in Functions

Decision D7. Working code: `knowledge/supabase-auth-engineer/examples/auth-guard.ts` (proven by examples 01 and 02).

## Every request, every function
1. `authorize(req)` is the first line of every handler: token from `Authorization: Bearer` only.
2. Verify with the project JWKS `<SUPABASE_URL>/auth/v1/.well-known/jwks.json` (cache 10 min; refetch once on unknown `kid`). Only `ES256`/`RS256`; reject `none`/`HS*`. Check `exp`, `iss = SUPABASE_URL + "/auth/v1"`, `aud` has `authenticated`, `role = "authenticated"`. Built in `netlify/functions/_shared/auth.ts` (no supabase-js).
3. Role from `public.profiles` with the caller's token (`apikey: SUPABASE_PUBLISHABLE_KEY`). Ignore `user_metadata`, `app_metadata`, custom claims and request headers.
4. Route matrix (default deny, D8 #4): `/api/drinks/*` public; `/api/vision` → `requireUser`; `/api/console/*` → `super_admin` (`requireSuperAdmin`; state-changing calls `requireConsoleWrite`; Approve `requireRecentSuperAdmin`). Console functions also need `CONSOLE_ENABLED=true`.
5. Errors `{ error: { code, message } }`: 401 `missing_token`/`invalid_token`/`token_expired`/`reauth_required`, 403 `forbidden`/`no_profile`/`mfa_required`/`csrf_failed` (request checks failed; runs before any Supabase call), 503 `auth_unavailable`. Never echo upstream details or tokens. Never log tokens.
6. Env: only `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`. No secret or service key anywhere.

## Approve (D4)
Order: `CONSOLE_ENABLED` → `CONSOLE_APPROVE_ENABLED` (both before request checks, auth, Blobs or GitHub) → POST + `Sec-Fetch-Site` same-origin (if sent) + `Origin` = site + `x-pb-console: 1` → authorize → `super_admin` → latest `amr` (`password` or `oauth`) ≤ 5 min old, else 401 `reauth_required` → (optional, lead's choice) `aal2` → then the approval pipeline's allow-list, content checks, base-SHA check, budgets and audit trail unchanged.

## Background jobs
None in v1 (D8 follow-up). If added in v1.1, forward the caller's token, re-run `authorize` at start and on retry, never store tokens in Blobs.

## Tests
Port examples 01–02 to Vitest in `tests/functions/` with a mock JWKS + PostgREST; add a QA check on a real project that `amr` timestamps survive refresh.
