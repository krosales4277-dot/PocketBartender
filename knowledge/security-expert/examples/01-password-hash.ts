// Superseded for Pocket Bartender by D7 (2026-11-28): the console password gate is not built any more. Sign-in is Supabase Auth and console access is the `super_admin` role (see `knowledge/supabase-auth-engineer/` and `docs/06-auth-and-roles.md`). Kept as general reference.
// Example 1: hash and verify the console password with scrypt at OWASP's minimum parameters
// (N=2^17, r=8, p=1). Docs: ../docs/owasp-password-storage.md
// Run: node 01-password-hash.ts
import assert from "node:assert/strict";
import { randomBytes, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from "node:crypto";

const scrypt = (pw: string, salt: Buffer, len: number, opts: ScryptOptions) =>
  new Promise<Buffer>((ok, fail) => scryptCb(pw, salt, len, opts, (e, k) => (e ? fail(e) : ok(k))));

const LOG_N = 17, R = 8, P = 1, KEYLEN = 64;
const MAXMEM = 256 * 1024 * 1024; // 128·N·r = 128 MiB needed; Node's default maxmem (32 MiB) would throw

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(pw.normalize("NFKC"), salt, KEYLEN, { N: 2 ** LOG_N, r: R, p: P, maxmem: MAXMEM });
  return `scrypt$${LOG_N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const [alg, logN, r, p, saltB64, keyB64] = stored.split("$");
  if (alg !== "scrypt" || Number(logN) < 17 || Number(r) < 8) return false;        // refuse weak params
  const expected = Buffer.from(keyB64, "base64");
  const actual = await scrypt(pw.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length,
    { N: 2 ** Number(logN), r: Number(r), p: Number(p), maxmem: MAXMEM });
  return actual.length === expected.length && timingSafeEqual(actual, expected);   // constant-time
}

// --- prove it ---
const t0 = Date.now();
const stored = await hashPassword("correct horse battery staple");
const ms = Date.now() - t0;
assert.match(stored, /^scrypt\$17\$8\$1\$[A-Za-z0-9+/=]{24}\$[A-Za-z0-9+/=]{88}$/);
assert.equal(await verifyPassword("correct horse battery staple", stored), true);
assert.equal(await verifyPassword("correct horse battery stapler", stored), false);
assert.notEqual(stored, await hashPassword("correct horse battery staple"), "unique salt per hash");
assert.equal(await verifyPassword("x", "scrypt$14$8$1$AAAA$AAAA"), false, "weak parameters rejected");
await assert.rejects(scrypt("x", randomBytes(16), 64, { N: 2 ** 17, r: 8, p: 1 }), /memory limit exceeded/i, "default maxmem is too small");
console.log(`PASS 01-password-hash: scrypt N=2^17 r=8 p=1, ~${ms} ms per hash`);
