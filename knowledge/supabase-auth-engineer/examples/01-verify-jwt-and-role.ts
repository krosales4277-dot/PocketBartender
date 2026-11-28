// Example 1: every function checks the Supabase access token AND the role on every request.
// Proves: valid tokens pass; forged, expired, alg-none/HS256, foreign-project, anon and malformed tokens fail;
// the role comes from public.profiles (RLS, caller's own token), never from token metadata; demotion takes
// effect on the next request; JWKS is cached; only the publishable key is ever sent; Supabase down → fail closed.
// Docs: ../docs/jwt-verification-in-functions.md, ../docs/rls-profiles-and-roles.md
// Run: node 01-verify-jwt-and-role.ts   (local mock Supabase; no network, no packages)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHmac } from "node:crypto";
import { authorize, verifyAccessToken, AuthError, resetJwksCache, toResponse, type Env, type Deps } from "./auth-guard.ts";
import { startMockSupabase, PUBLISHABLE } from "./mock-supabase.ts";

const sb = await startMockSupabase();
const env: Env = { SUPABASE_URL: sb.url, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE };
const deps: Deps = { fetch, nowS: () => Math.floor(Date.now() / 1000) };
const SITE = "https://pocketbartender.example";
const req = (path: string, token?: string, extra: Record<string, string> = {}) =>
  new Request(SITE + path, { headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra } });
async function code(p: Promise<unknown>): Promise<string> {
  try { await p; return "ok"; } catch (e) { if (e instanceof AuthError) return `${e.status} ${e.code}`; throw e; }
}

try {
  const owner = sb.mint(); sb.profiles.set(owner.claims.sub, "super_admin");
  const member = sb.mint(); sb.profiles.set(member.claims.sub, "user");

  // Happy paths and the role matrix
  const a = await authorize(req("/api/console/agents", owner.token), env, deps);
  assert.equal(a.role, "super_admin");
  assert.equal(await code(authorize(req("/api/drinks/candidates", member.token), env, deps)), "ok");
  assert.equal(await code(authorize(req("/api/vision", member.token), env, deps)), "ok");
  assert.equal(await code(authorize(req("/api/console/agents", member.token), env, deps)), "403 forbidden", "users can't open the Agents page");
  assert.equal(await code(authorize(req("/api/console/chat", member.token), env, deps)), "403 forbidden", "users can't chat with agents");
  assert.equal(await code(authorize(req("/api/unknown", owner.token), env, deps)), "403 forbidden", "unlisted routes are denied");

  // The client can't promote itself: metadata and extra claims are ignored, only the profiles row counts
  const sneaky = sb.mint({ user_metadata: { role: "super_admin" }, app_metadata: { role: "super_admin" }, app_role: "super_admin" });
  sb.profiles.set(sneaky.claims.sub, "user");
  assert.equal(await code(authorize(req("/api/console/agents", sneaky.token), env, deps)), "403 forbidden");
  assert.equal(await code(authorize(req("/api/console/agents", owner.token, { "x-role": "super_admin" }), env, deps)), "ok");

  // Missing or malformed tokens
  assert.equal(await code(authorize(req("/api/drinks/x"), env, deps)), "401 missing_token");
  assert.equal(await code(authorize(new Request(SITE + "/api/drinks/x?access_token=" + member.token), env, deps)), "401 missing_token", "query string is never read");
  assert.equal(await code(authorize(req("/api/drinks/x", undefined, { cookie: `sb-access-token=${member.token}` }), env, deps)), "401 missing_token", "cookies are never read");
  assert.equal(await code(authorize(req("/api/drinks/x", "a.b"), env, deps)), "401 missing_token");

  // Forged tokens
  const [h, , s] = member.token.split(".");
  const evilPayload = Buffer.from(JSON.stringify({ ...member.claims, sub: owner.claims.sub })).toString("base64url");
  assert.equal(await code(authorize(req("/api/console/agents", `${h}.${evilPayload}.${s}`), env, deps)), "401 invalid_token", "tampered payload");
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint({}, { alg: "none" }).token), env, deps)), "401 invalid_token", "alg none");
  const hsHeader = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT", kid: "x" })).toString("base64url");
  const hsBody = Buffer.from(JSON.stringify(member.claims)).toString("base64url");
  const hsSig = createHmac("sha256", PUBLISHABLE).update(`${hsHeader}.${hsBody}`).digest("base64url");
  assert.equal(await code(authorize(req("/api/drinks/x", `${hsHeader}.${hsBody}.${hsSig}`), env, deps)), "401 invalid_token", "HS256 signed with a public value");
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint({}, { key: sb.foreignKey() }).token), env, deps)), "401 invalid_token", "another project's key");
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint({}, { iss: "https://other.example/auth/v1" }).token), env, deps)), "401 invalid_token", "wrong issuer");
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint({ exp: deps.nowS() - 1 }).token), env, deps)), "401 token_expired");
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint({ role: "anon", aud: "anon" }).token), env, deps)), "401 invalid_token", "anon tokens");
  // The function's own check must reject forgeries by itself (not rely on PostgREST rejecting them later)
  for (const [why, t] of [["tampered", `${h}.${evilPayload}.${s}`], ["foreign key", sb.mint({}, { key: sb.foreignKey() }).token],
                          ["alg none", sb.mint({}, { alg: "none" }).token], ["HS256", `${hsHeader}.${hsBody}.${hsSig}`]] as const)
    assert.equal(await code(verifyAccessToken(t, env, deps)), "401 invalid_token", `verifyAccessToken alone rejects: ${why}`);

  // A signed-in account with no profile row (trigger failed, or deleted) gets nothing
  assert.equal(await code(authorize(req("/api/drinks/x", sb.mint().token), env, deps)), "403 no_profile");

  // Demotion is immediate: role is read on every request, not cached in the token
  sb.profiles.set(owner.claims.sub, "user");
  assert.equal(await code(authorize(req("/api/console/agents", owner.token), env, deps)), "403 forbidden");
  sb.profiles.set(owner.claims.sub, "super_admin");

  // JWKS is fetched once and cached; a rotated key is picked up by one refetch (after the 60 s guard)
  const before = sb.calls.jwks;
  for (let i = 0; i < 5; i++) await authorize(req("/api/drinks/x", member.token), env, deps);
  assert.equal(sb.calls.jwks, before, "cached JWKS");
  sb.rotateKey();
  const rotated = sb.mint(); sb.profiles.set(rotated.claims.sub, "user");
  const later: Deps = { fetch, nowS: () => Math.floor(Date.now() / 1000) + 61 };
  assert.equal(await code(authorize(req("/api/drinks/x", rotated.token), env, later)), "ok", "new signing key accepted after one JWKS refetch");
  assert.equal(sb.calls.jwks, before + 1, "one refetch for the new kid");

  // Only the publishable key and the caller's own token ever go to Supabase
  for (const hdr of sb.calls.rest) {
    assert.equal(hdr.apikey, PUBLISHABLE);
    assert.match(String(hdr.authorization), /^Bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  }
  const src = readFileSync(new URL("./auth-guard.ts", import.meta.url), "utf8");
  assert.doesNotMatch(src, /service_role|sb_secret_|SUPABASE_SECRET|SERVICE_ROLE/, "no secret key in the function code path");

  // Supabase unreachable → fail closed with a generic message
  sb.setRestDown(true);
  const err = await authorize(req("/api/drinks/x", member.token), env, deps).catch(e => e);
  assert.ok(err instanceof AuthError && err.status === 503);
  const body = await toResponse(err).json();
  assert.deepEqual(body, { error: { code: "auth_unavailable", message: "Sign-in is unavailable right now." } });
  sb.setRestDown(false);

  console.log(`PASS 01-verify-jwt-and-role: role matrix, 9 forged/invalid token kinds, metadata ignored, demotion immediate, JWKS cached (${sb.calls.jwks} fetches), publishable key only`);
} finally {
  resetJwksCache();
  await sb.close();
}
