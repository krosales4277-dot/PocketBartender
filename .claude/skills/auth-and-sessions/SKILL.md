---
name: auth-and-sessions
description: "Pocket Bartender's Agent Console password gate and sessions: scrypt password hash, HMAC-signed HttpOnly SameSite=Strict cookie, expiry, lockout, re-auth on Approve. Use when building or changing console login or session checks."
metadata:
  roster-id: S26
  owner: security-expert
---

# Auth and sessions (Agent Console)

Free plan (D3) → no Netlify Password Protection; the gate is in the app.

- Login `POST /api/console/login`: compare the password with `CONSOLE_PASSWORD_HASH` using `crypto.scrypt` + `crypto.timingSafeEqual`. OWASP minimum parameters: **N=2^17, r=8, p=1**; these need `maxmem: 256 * 1024 * 1024` (Node's 32 MiB default throws). Store as `scrypt$17$8$1$<salt>$<hash>`. Working code: `knowledge/security-expert/examples/01-password-hash.ts`.
- Rate limit: the Netlify rule on this function (5/min/IP) plus a Blobs counter: 10 failures per IP per day → locked until tomorrow. Always the same generic error.
- Session cookie (OWASP recommends the `__Host-` prefix, which requires `Path=/` and no `Domain`): `__Host-pb_session=<base64url(payload)>.<base64url(HMAC-SHA256(SESSION_SECRET, payload))>`; payload `{ sid, iat, seen }` with a 128-bit `sid`; `Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=28800`. Timeouts: idle 15 min, absolute 8 h.
- Every console function: verify HMAC (timing-safe) and the timeouts first; then for POST/PUT/DELETE check `Sec-Fetch-Site` is `same-origin` (OWASP's primary CSRF signal; if absent, fall back to the next checks), `Origin` equals the site, and the `x-pb-console: 1` header. Working code: `knowledge/security-expert/examples/02-session-cookie-and-csrf.ts`.
- Logout clears the cookie (Max-Age=0) and adds the `sid` to a Blobs deny-list until it would expire. Rotating `SESSION_SECRET` logs everyone out.
- Optional: ask for the password again on **Approve** (step-up), valid 5 minutes.
- Accessibility (WCAG 3.3.8): allow paste and password managers; `autocomplete="current-password"`; no CAPTCHA.
- Never log passwords, cookies or hashes.
