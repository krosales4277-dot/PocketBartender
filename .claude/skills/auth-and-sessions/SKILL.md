---
name: auth-and-sessions
description: "Pocket Bartender's Agent Console password gate and sessions: scrypt password hash, HMAC-signed HttpOnly SameSite=Strict cookie, expiry, lockout, re-auth on Approve. Use when building or changing console login or session checks."
metadata:
  roster-id: S26
  owner: security-expert
---

# Auth and sessions (Agent Console)

Free plan (D3) → no Netlify Password Protection; the gate is in the app.

- Login `POST /api/console/login`: compare the password with `CONSOLE_PASSWORD_HASH` using `crypto.scrypt` + `crypto.timingSafeEqual`. Store hash as `scrypt$N$r$p$salt$hash`.
- Rate limit: the Netlify rule on this function (5/min/IP) plus a Blobs counter: 10 failures per IP per day → locked until tomorrow. Always the same generic error.
- Session cookie: `pb_session=<base64url(payload)>.<base64url(HMAC-SHA256(SESSION_SECRET, payload))>`; payload `{ sid, iat, exp }`; `HttpOnly; Secure; SameSite=Strict; Path=/api/console; Max-Age=28800` (8 h).
- Every console function: verify HMAC (timing-safe) and `exp` first; then for POST/PUT/DELETE check `Origin` and the `x-pb-console: 1` header.
- Logout clears the cookie. Rotating `SESSION_SECRET` logs everyone out.
- Optional: ask for the password again on **Approve** (step-up), valid 5 minutes.
- Accessibility (WCAG 3.3.8): allow paste and password managers; `autocomplete="current-password"`; no CAPTCHA.
- Never log passwords, cookies or hashes.
