// Superseded for Pocket Bartender by D7 (2026-11-28): the console password gate is not built any more. Sign-in is Supabase Auth and console access is the `super_admin` role (see `knowledge/supabase-auth-engineer/` and `docs/06-auth-and-roles.md`). Kept as general reference. The CSRF checks (csrfOk) still apply to console requests.
// Example 2: stateless signed session cookie (__Host- prefix) + CSRF checks for the console.
// Docs: ../docs/owasp-session-and-csrf.md
// Run: node 02-session-cookie-and-csrf.ts
import assert from "node:assert/strict";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const COOKIE = "__Host-pb_session";
const IDLE_S = 15 * 60, ABSOLUTE_S = 8 * 60 * 60;
type Session = { sid: string; iat: number; seen: number };

const b64u = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (secret: string, payload: string) => createHmac("sha256", secret).update(payload).digest();

export function issueCookie(secret: string, now: number, sid = randomBytes(16).toString("hex")): string {   // 128-bit sid
  const payload = b64u(JSON.stringify({ sid, iat: now, seen: now } satisfies Session));
  const value = `${payload}.${b64u(sign(secret, payload))}`;
  return `${COOKIE}=${value}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${ABSOLUTE_S}`;   // no Domain
}

export function readSession(secret: string, cookieHeader: string | null, now: number, revoked = new Set<string>()): Session | null {
  const raw = cookieHeader?.split(/;\s*/).find(c => c.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const expected = sign(secret, payload), given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const s = JSON.parse(Buffer.from(payload, "base64url").toString()) as Session;
  if (now - s.iat > ABSOLUTE_S || now - s.seen > IDLE_S || revoked.has(s.sid)) return null;
  return s;
}

/** Sec-Fetch-Site first (OWASP's primary signal), then Origin, then our custom header. */
export function csrfOk(req: Request, siteOrigin: string): boolean {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return true;
  const sfs = req.headers.get("sec-fetch-site");
  if (sfs && sfs !== "same-origin") return false;
  if (req.headers.get("origin") !== siteOrigin) return false;
  return req.headers.get("x-pb-console") === "1";
}

// --- prove it ---
const SECRET = randomBytes(32).toString("hex"), ORIGIN = "https://pocketbartender.netlify.app", now = 1_800_000_000;
const setCookie = issueCookie(SECRET, now);
assert.match(setCookie, /^__Host-pb_session=[^;]+; Secure; HttpOnly; SameSite=Strict; Path=\/; Max-Age=28800$/);
assert.doesNotMatch(setCookie, /Domain=/i, "__Host- cookies must not set Domain");
const cookieHeader = setCookie.split(";")[0];

const s = readSession(SECRET, cookieHeader, now + 60);
assert.ok(s && s.sid.length === 32);
assert.equal(readSession(SECRET, cookieHeader, now + IDLE_S + 1), null, "idle timeout");
assert.equal(readSession("other-secret", cookieHeader, now), null, "wrong key");
const [p, m] = cookieHeader.split("=")[1].split(".");
const forged = b64u(JSON.stringify({ sid: "admin", iat: now, seen: now }));
assert.equal(readSession(SECRET, `${COOKIE}=${forged}.${m}`, now), null, "tampered payload");
assert.equal(readSession(SECRET, cookieHeader, now, new Set([s!.sid])), null, "revoked on logout");

const post = (h: Record<string, string>) => new Request(ORIGIN + "/api/console/proposals/p1/approve", { method: "POST", headers: h });
assert.equal(csrfOk(post({ "sec-fetch-site": "same-origin", origin: ORIGIN, "x-pb-console": "1" }), ORIGIN), true);
assert.equal(csrfOk(post({ "sec-fetch-site": "cross-site", origin: "https://evil.example", "x-pb-console": "1" }), ORIGIN), false);
assert.equal(csrfOk(post({ "sec-fetch-site": "same-site", origin: ORIGIN, "x-pb-console": "1" }), ORIGIN), false, "same-site is not same-origin");
assert.equal(csrfOk(post({ origin: ORIGIN }), ORIGIN), false, "missing custom header");
assert.equal(csrfOk(post({ origin: ORIGIN, "x-pb-console": "1" }), ORIGIN), true, "old browser without Sec-Fetch-Site");
console.log("PASS 02-session-cookie-and-csrf: __Host- cookie, HMAC, idle/absolute timeouts, revocation, Sec-Fetch-Site + Origin + header");
void p;
