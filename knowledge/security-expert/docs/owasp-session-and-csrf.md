# OWASP Session Management and CSRF Prevention (notes)

> **Superseded for Pocket Bartender by D7 (2026-11-28):** the console password gate is not built any more. Sign-in is Supabase Auth and console access is the `super_admin` role (see `../../supabase-auth-engineer/` and `docs/06-auth-and-roles.md`). Kept as general reference.

Sources (read 2026-11-28):
* https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html
* https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html

## Sessions
* Session identifiers: at least **64 bits** of entropy from a CSPRNG (prefer more).
* Cookie: `Secure` and `HttpOnly` are mandatory; `SameSite=Strict` preferred; don't set `Domain`; `Path` as restrictive as possible.
* **`__Host-` prefix**: requires `Secure`, no `Domain`, `Path=/`; "recommended for session IDs to prevent subdomain forgery and HTTPS downgrade attacks". (This overrides our earlier `Path=/api/console` idea: use `__Host-pb_session; Path=/`.)
* Timeouts: idle 2–5 min for high-value apps, 15–30 min for low-risk; absolute 4–8 h for a working day. Our console approves code to production → idle **15 min**, absolute **8 h**, plus re-auth for Approve.
* Renew the session ID after login or any privilege change; on logout clear the cookie (Max-Age=0) **and** revoke server-side.
  For our stateless HMAC cookie, server-side revocation = a `sessions` deny-list in Blobs keyed by `sid` until `exp`, or rotate `SESSION_SECRET` to log everyone out.

## CSRF
* "`Sec-Fetch-Site` is the primary signal for CSRF protection": accept state-changing requests only when it is `same-origin` (or absent from old browsers, then fall back to Origin).
* Verify `Origin` (or `Referer`) equals our site origin.
* Custom request header (e.g. `X-PB-Console: 1`): requests with custom headers are preflighted, so a cross-site form can't send it.
* `SameSite` cookies are defence in depth, not the only control.
* Signed double-submit tokens, if ever used, must be bound to the session and HMAC-signed.
See `../examples/02-session-cookie-and-csrf.ts`.
