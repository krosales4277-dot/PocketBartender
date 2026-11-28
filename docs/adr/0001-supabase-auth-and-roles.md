# ADR 0001: Supabase Auth with roles read from `profiles` on every request

## Status
Proposed (2026-11-28), implementing lead decision D7. Becomes Accepted when the lead confirms questions 1–5 under "Still open" in `docs/decisions.md`. Reviewed by `security-expert` (checklist in the change summary); `netlify-engineer` review of §Consequences (CSP, env, previews) is due before the build.

## Context
The lead decided (D7) that people sign in with Supabase Auth (email and password, or Google), that a `profiles` table holds a role (`user` by default, `super_admin` set by the owner), that only `super_admin` may use the Agent Console, that every Netlify Function checks the access token and the role on every request, and that only the project URL and publishable key are used. This partly supersedes D1 (no other servers) and D3 (rate-limit rule on `/api/console/login`, app password gate). The Agent Console can commit to `main` (D4), so a wrong role check means someone else's code in production. We are on the Netlify Free plan (2 rate-limit rules, 60 s functions). Supabase's own docs were unreachable from the authoring environment; supabase-js 2.119.2 source was read, and the SQL was proven on PostgreSQL 16.

## Decision
We will verify the access token inside each function against the project's JWKS (ES256/RS256 only, checking `exp`, `iss`, `aud`, `role`), as supabase-js `getClaims` does, and require the Supabase project to use asymmetric signing keys.

We will read the role from `public.profiles` on every request, using the caller's own token and the publishable key, so RLS returns only the caller's row. We will not use a custom access-token claim, because a claim keeps an old role until the token expires, and needs an auth hook.

We will keep the browser session in supabase-js's default `localStorage` with the PKCE flow, and compensate for XSS exposure with a strict CSP, no untrusted HTML, and a 5-minute recent-sign-in requirement (from the token's `amr` timestamps) for Approve.

We will create profiles only by a trigger on `auth.users`, grant API roles `select` only, and add a guard trigger against role changes. `super_admin` is granted only in the Supabase SQL editor by the owner.

Background jobs re-check the forwarded token of the super_admin who started them. The second Free-plan rate-limit rule moves from `/api/console/login` (gone) to `/api/drinks/*`, pending the lead's confirmation.

## Consequences
* Positive: one trusted identity source; instant demotion; no secret key anywhere; no password hash or session secret of our own to manage; the console's highest-value action needs a fresh sign-in.
* Negative: a new external dependency. If Supabase is down, every function fails closed (503) and only cached recipes work. One extra Supabase call per request. Tokens in `localStorage` turn any XSS into account takeover until the token expires. The drinks and photo features need an account (unless the lead decides otherwise). PKCE email links opened outside the installed iOS PWA need `token_hash` templates.
* Neutral: CSP `connect-src` gains the exact Supabase origin; env vars `SUPABASE_URL`/`SUPABASE_PUBLISHABLE_KEY` replace `CONSOLE_PASSWORD_HASH`/`SESSION_SECRET`; `auth-login.mts` is removed from the plan; a new agent (`supabase-auth-engineer`) owns this area.
* Details: `docs/06-auth-and-roles.md`. Tests: `knowledge/supabase-auth-engineer/examples/` (to be ported to `tests/`).
