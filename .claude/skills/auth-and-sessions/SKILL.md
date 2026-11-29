---
name: auth-and-sessions
description: "Pocket Bartender's session and access rules since D7 (Supabase Auth): where the session lives, how tokens travel, timeouts and sign-out, who may use the Agent Console (super_admin), step-up sign-in for Approve, and what replaced the old console password gate. Use when designing or reviewing anything about sessions, sign-in state or console access."
metadata:
  roster-id: S26
  owner: security-expert
---

# Auth and sessions (D7: Supabase)

The console password gate (scrypt `CONSOLE_PASSWORD_HASH`, HMAC `__Host-pb_session` cookie, `SESSION_SECRET`, `/api/console/login`) is **superseded by D7 and must not be built**. Implementation skills: `supabase-auth-flows` (browser), `supabase-jwt-in-functions` (server), `supabase-rls-and-roles` (database). Design: `docs/06-auth-and-roles.md`.

- **Identity:** Supabase Auth (email + password with email confirmation, or Google). Only `SUPABASE_URL` + `SUPABASE_PUBLISHABLE_KEY`; never a secret/service key.
- **Session:** `AuthClient` from `@supabase/auth-js` (supabase-js was removed: its bundle contains `sb_secret_`), default `localStorage`, PKCE flow. Treat any XSS as account takeover: strict CSP, no untrusted HTML, no third-party scripts.
- **Transport:** access token only in `Authorization: Bearer`, never in URLs, cookies or logs.
- **Every function, every request:** verify the token (JWKS) and read `profiles.role` under RLS. Never trust a role from the client.
- **Console:** `super_admin` only (Agents page, chat, proposals, Approve; no background jobs in v1). Switches: `CONSOLE_ENABLED` (all console functions) and `CONSOLE_APPROVE_ENABLED` (Approve only), each on only when exactly `true`. Per-user daily limits: vision 30, messages 200, proposals 20. Hidden UI is not a control.
- **Approve step-up (`requireRecentSuperAdmin`):** sign-in (`amr` password/oauth) ≤ 5 minutes old, else 401 `reauth_required` → re-sign-in sheet. Optional `aal2` (MFA) is the lead's call.
- **Sign-out:** `signOut({ scope: "local" })`. The access token stays valid until it expires, so emergency revocation = demote in SQL (instant, because roles are read per request).
- **Request checks on state-changing console calls** (`requireConsoleWrite`; failure = 403 `csrf_failed`, distinct from `forbidden`; defence in depth): `Sec-Fetch-Site` same-origin when sent, `Origin` = site, `x-pb-console: 1`.
- **Accessibility (WCAG 3.3.8):** paste and password managers allowed, correct `autocomplete`, Google option, no CAPTCHA puzzles.
- Never log passwords, tokens, refresh tokens or full JWT payloads.
