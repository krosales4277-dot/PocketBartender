# OWASP Top 10:2025 — and where each lands in Pocket Bartender

Source: https://owasp.org/Top10/ (redirects to https://top10.owasp.org/2025/, read 2026-11-28).

| ID | Category | Our main exposure → control |
|---|---|---|
| A01:2025 | Broken Access Control | Console functions reachable without a session → verify the signed cookie first in **every** console function; server-side path allow-list |
| A02:2025 | Security Misconfiguration | Missing CSP/headers, secrets in wrong env scope → `_headers` CSP, Functions-only secret env vars |
| A03:2025 | Software Supply Chain Failures | Malicious dependency or agent-added dep → lockfile, `npm audit`, deps editable only by humans |
| A04:2025 | Cryptographic Failures | Weak password hash, unsigned cookies → scrypt N=2^17, HMAC-SHA256 cookies |
| A05:2025 | Injection | XSS via recipe/agent text; prompt injection → render as text, CSP; see `owasp-llm01-prompt-injection.md` |
| A06:2025 | Insecure Design | AI commits without review → human Approve, propose-only tools |
| A07:2025 | Authentication Failures | Brute force on console login → rate-limit rule + lockout |
| A08:2025 | Software or Data Integrity Failures | Unreviewed code reaching `main` → allow-list + diff + conflict checks |
| A09:2025 | Security Logging and Alerting Failures | No audit trail → proposal records + commit messages referencing proposals |
| A10:2025 | Mishandling of Exceptional Conditions | Leaky errors, half-applied commits → generic errors, atomic commits, idempotent jobs |
