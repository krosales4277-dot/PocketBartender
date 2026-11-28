// Example 2: Approve (commit to main, D4) needs more than a valid session:
// same-origin request checks, super_admin read from profiles, and a recent sign-in (amr timestamp ≤ 5 min).
// Stale sign-ins get 401 reauth_required so the console asks the owner to sign in again (password or Google).
// Optional: require aal2 (MFA) once the lead enrols a TOTP factor.
// Docs: ../docs/jwt-verification-in-functions.md (amr), ../docs/supabase-js-auth-client.md (reauthenticate is NOT this)
// Run: node 02-approve-step-up.ts   (local mock Supabase; no network, no packages)
import assert from "node:assert/strict";
import { approveGuard, AuthError, resetJwksCache, type Env, type Deps } from "./auth-guard.ts";
import { startMockSupabase, PUBLISHABLE } from "./mock-supabase.ts";

const sb = await startMockSupabase();
const env: Env = { SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE };
const nowS = () => Math.floor(Date.now() / 1000);
const deps: Deps = { fetch, nowS };
const SITE = "https://pocketbartender.example";
const approve = (token: string, h: Record<string, string> = {}) => new Request(`${SITE}/api/console/proposals/p_1/approve`, {
  method: "POST", headers: { authorization: `Bearer ${token}`, origin: SITE, "sec-fetch-site": "same-origin", "x-pb-console": "1", ...h } });
async function code(p: Promise<unknown>) { try { await p; return "ok"; } catch (e) { if (e instanceof AuthError) return `${e.status} ${e.code}`; throw e; } }
const owner = (amr: unknown, extra: Record<string, unknown> = {}) => { const t = sb.mint({ amr, ...extra }); sb.profiles.set(t.claims.sub, "super_admin"); return t.token; };

try {
  const opts = { siteOrigin: SITE };
  assert.equal(await code(approveGuard(approve(owner([{ method: "password", timestamp: nowS() - 60 }])), env, deps, opts)), "ok", "signed in a minute ago");
  assert.equal(await code(approveGuard(approve(owner([{ method: "oauth", timestamp: nowS() - 120 }])), env, deps, opts)), "ok", "Google sign-in counts");
  assert.equal(await code(approveGuard(approve(owner([{ method: "password", timestamp: nowS() - 600 }])), env, deps, opts)), "401 reauth_required", "10 minutes is too old");
  assert.equal(await code(approveGuard(approve(owner(["password"])), env, deps, opts)), "401 reauth_required", "no timestamps → fail closed");
  assert.equal(await code(approveGuard(approve(owner([])), env, deps, opts)), "401 reauth_required");
  assert.equal(await code(approveGuard(approve(owner([{ method: "otp", timestamp: nowS() }])), env, deps, opts)), "401 reauth_required", "only password or Google sign-in counts");

  const member = sb.mint(); sb.profiles.set(member.claims.sub, "user");
  assert.equal(await code(approveGuard(approve(member.token), env, deps, opts)), "403 forbidden", "a fresh user is still not super_admin");

  // Request checks run before any Supabase call
  const restCalls = sb.calls.rest.length;
  const fresh = owner([{ method: "password", timestamp: nowS() }]);
  assert.equal(await code(approveGuard(approve(fresh, { "sec-fetch-site": "cross-site" }), env, deps, opts)), "403 forbidden");
  assert.equal(await code(approveGuard(approve(fresh, { "sec-fetch-site": "same-site" }), env, deps, opts)), "403 forbidden");
  assert.equal(await code(approveGuard(approve(fresh, { origin: "https://evil.example" }), env, deps, opts)), "403 forbidden");
  assert.equal(await code(approveGuard(approve(fresh, { "x-pb-console": "" }), env, deps, opts)), "403 forbidden");
  assert.equal(await code(approveGuard(new Request(`${SITE}/api/console/proposals/p_1/approve`, { headers: { authorization: `Bearer ${fresh}` } }), env, deps, opts)), "403 forbidden", "GET never approves");
  assert.equal(sb.calls.rest.length, restCalls, "no Supabase call for forged requests");

  // MFA option
  const withMfa = { ...opts, requireAal2: true };
  assert.equal(await code(approveGuard(approve(fresh), env, deps, withMfa)), "403 mfa_required");
  assert.equal(await code(approveGuard(approve(owner([{ method: "password", timestamp: nowS() }, { method: "totp", timestamp: nowS() }], { aal: "aal2" })), env, deps, withMfa)), "ok");

  console.log("PASS 02-approve-step-up: super_admin + sign-in ≤ 5 min (password or Google) + same-origin checks; stale → reauth_required; optional aal2");
} finally {
  resetJwksCache();
  await sb.close();
}
