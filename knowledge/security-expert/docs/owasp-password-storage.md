# OWASP Password Storage Cheat Sheet (notes)

> **Superseded for Pocket Bartender by D7 (2026-11-28):** the console password gate is not built any more. Sign-in is Supabase Auth and console access is the `super_admin` role (see `../../supabase-auth-engineer/` and `docs/06-auth-and-roles.md`). Kept as general reference.

Source: https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html (read 2026-11-28).

Recommended, in order, with OWASP's minimum parameters:
1. **Argon2id**: 19 MiB memory, 2 iterations, parallelism 1 (equivalent options listed, e.g. m=46 MiB t=1; m=12 MiB t=3).
2. **scrypt**: "minimum CPU/memory cost parameter of (2^17), a minimum block size of 8 (1024 bytes), and a parallelization parameter of 1" (alternatives N=2^16…2^13 with higher p).
3. **bcrypt**: work factor ≥ 10, 72-byte password limit.
4. **PBKDF2**: ≥ 600,000 iterations with HMAC-SHA-256.

* Salt: "A unique salt must be added to each password."
* Pepper: optional defence in depth; "should not be stored along with the generated hash" (keep it in a secrets store).

## Our choice
Node has no built-in Argon2, so the console password uses **`crypto.scrypt` with N=2^17, r=8, p=1**, a random 16-byte salt, 64-byte key, compared with `crypto.timingSafeEqual`. Memory needed is 128·N·r ≈ 128 MiB, above Node's default `maxmem` (32 MiB), so pass `maxmem: 256 * 1024 * 1024`. Netlify functions have 1024 MB. Stored as `scrypt$17$8$1$<salt b64>$<hash b64>` in `CONSOLE_PASSWORD_HASH`. See `../examples/01-password-hash.ts`.
