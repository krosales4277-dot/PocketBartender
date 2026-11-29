// Auth guard (netlify/functions/_shared/auth.ts) and sign-in helpers (src/lib/supabase.ts, src/auth/*).
// Ported from knowledge/supabase-auth-engineer/examples/01-verify-jwt-and-role.ts and 02-approve-step-up.ts.
// Mock Supabase: an in-memory fetch that serves the JWKS and the profiles endpoint with RLS semantics
// (only the caller's own row, and only when PostgREST would accept the token). No network, no real project.
import { createHmac, generateKeyPairSync, randomUUID, sign, verify, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AUTH_ERROR_CODES, AuthError, authErrorResponse, bearerToken, checkConsoleRequest, lastSignInAt, readAuthEnv, readRole,
  requireConsoleWrite, requireRecentSuperAdmin, requireSuperAdmin, requireUser, resetJwksCache, verifyAccessToken,
  type AuthDeps, type AuthEnv, type Claims,
} from "../../netlify/functions/_shared/auth";
import { AUTH_ERROR_CODES as CONTRACT_AUTH_CODES, ERROR_STATUS } from "../../src/shared/contracts/errors";
import { apiFetch, apiPathname, isPublicApiPath, isPublishableKey, readBrowserConfig } from "../../src/lib/supabase";
import { BUSY, COPY, MIN_PASSWORD_LENGTH, messageForError, validateEmail, validateNewPassword } from "../../src/auth/messages";
import { authPageFor, parseAuthLink, rememberNext, safeNextPath, takeNext } from "../../src/auth/links";

const SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co"; // placeholder ref, never a real project
const PUBLISHABLE = "sb_publishable_TEST_PLACEHOLDER_NOT_A_REAL_KEY";
const ENV = { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE };
const SITE = "https://pocketbartender.example";
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

type Key = { kid: string; alg: "ES256" | "RS256"; priv: KeyObject; pub: KeyObject };
const newKey = (alg: "ES256" | "RS256" = "ES256"): Key => {
  const { privateKey, publicKey } = alg === "ES256"
    ? generateKeyPairSync("ec", { namedCurve: "P-256" })
    : generateKeyPairSync("rsa", { modulusLength: 2048 });
  return { kid: randomUUID(), alg, priv: privateKey, pub: publicKey };
};
const sigOf = (k: Key, data: string) =>
  sign("sha256", Buffer.from(data), k.alg === "ES256" ? { key: k.priv, dsaEncoding: "ieee-p1363" } : k.priv).toString("base64url");

function mockSupabase() {
  let keys: Key[] = [newKey("ES256"), newKey("RS256")];
  const profiles = new Map<string, string>();
  const calls = { jwks: 0, rest: [] as Headers[] };
  let down: "none" | "rest" | "jwks" = "none";
  let emptyJwks = false;
  let clock = Math.floor(Date.now() / 1000);

  // What PostgREST does before RLS: verify the JWT itself.
  const tokenClaims = (authz: string | null): Claims | null => {
    const [h, p, s] = (authz ?? "").replace(/^Bearer /, "").split(".");
    try {
      const header = JSON.parse(Buffer.from(h ?? "", "base64url").toString()) as { kid: string; alg: string };
      const k = keys.find((x) => x.kid === header.kid && x.alg === header.alg);
      if (!k) return null;
      const data = Buffer.from(`${h}.${p}`);
      const okSig = verify("sha256", data, k.alg === "ES256" ? { key: k.pub, dsaEncoding: "ieee-p1363" } : k.pub, Buffer.from(s ?? "", "base64url"));
      const c = JSON.parse(Buffer.from(p ?? "", "base64url").toString()) as Claims;
      return okSig && c.exp > clock ? c : null;
    } catch { return null; }
  };

  const fetchMock: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const headers = new Headers(init?.headers);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.origin !== SUPABASE_URL) throw new Error(`unexpected host ${url.origin}`);
    if (url.pathname === "/auth/v1/.well-known/jwks.json") {
      calls.jwks++;
      if (down === "jwks") throw new TypeError("fetch failed");
      if (emptyJwks) return json(200, { keys: [] });
      return json(200, { keys: keys.map((k) => ({ ...k.pub.export({ format: "jwk" }), kid: k.kid, alg: k.alg, use: "sig", key_ops: ["verify"], ext: true })) });
    }
    if (url.pathname === "/rest/v1/profiles") {
      calls.rest.push(headers);
      if (down === "rest") return json(500, { message: "internal details that must not leak" });
      if (headers.get("apikey") !== PUBLISHABLE) return json(401, { message: "Invalid API key" });
      const c = tokenClaims(headers.get("authorization"));
      if (!c) return json(401, { code: "PGRST301", message: "JWT invalid" });
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const rows = [...profiles].filter(([pid]) => pid === c.sub && pid === id).map(([, role]) => ({ role }));
      return json(200, rows);
    }
    return json(404, {});
  };

  function mint(over: Partial<Claims> & Record<string, unknown> = {}, opt: { alg?: string; kid?: string; key?: Key; iss?: string } = {}) {
    const key = opt.key ?? keys[0]!;
    const claims = {
      aal: "aal1", amr: [{ method: "password", timestamp: clock - 30 }], aud: "authenticated", email: "someone@example.com",
      exp: clock + 3600, iat: clock - 30, is_anonymous: false, iss: opt.iss ?? `${SUPABASE_URL}/auth/v1`, role: "authenticated",
      session_id: randomUUID(), sub: randomUUID(), app_metadata: {}, user_metadata: {}, ...over,
    } as Claims;
    const header = { alg: opt.alg ?? key.alg, typ: "JWT", kid: opt.kid ?? key.kid };
    const data = `${b64(header)}.${b64(claims)}`;
    return { token: `${data}.${opt.alg === "none" ? "AA" : sigOf(key, data)}`, claims }; // "AA": non-empty, so it reaches the alg check
  }

  return {
    fetch: fetchMock, profiles, calls, mint, keys: () => keys,
    rotate: () => { keys = [newKey("ES256"), ...keys]; },
    foreign: () => newKey("ES256"),
    setDown: (v: "none" | "rest" | "jwks") => { down = v; },
    setEmptyJwks: (v: boolean) => { emptyJwks = v; },
    now: () => clock,
    advance: (s: number) => { clock += s; },
  };
}

let sb: ReturnType<typeof mockSupabase>;
let opts: { env: Record<string, string | undefined>; deps: AuthDeps };
const req = (path: string, token?: string, extra: Record<string, string> = {}, init: RequestInit = {}) =>
  new Request(SITE + path, { ...init, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra } });
async function outcome(p: Promise<unknown>): Promise<string> {
  try { await p; return "ok"; } catch (e) { if (e instanceof AuthError) return `${e.status} ${e.code}`; throw e; }
}
const asUser = (role: "user" | "super_admin", over: Partial<Claims> = {}) => {
  const t = sb.mint(over); sb.profiles.set(t.claims.sub, role); return t;
};

beforeEach(() => {
  resetJwksCache();
  sb = mockSupabase();
  opts = { env: { ...ENV }, deps: { fetch: sb.fetch, nowS: sb.now, timeoutMs: 5000 } };
});
afterEach(() => resetJwksCache());

describe("function guard: token checks", () => {
  it("accepts a valid ES256 token and a valid RS256 token", async () => {
    const es = asUser("user");
    expect((await requireUser(req("/api/vision", es.token), opts)).role).toBe("user");
    const rs = sb.mint({}, { key: sb.keys().find((k) => k.alg === "RS256")! });
    sb.profiles.set(rs.claims.sub, "user");
    expect(await outcome(requireUser(req("/api/vision", rs.token), opts))).toBe("ok");
  });

  it("takes the token only from Authorization: Bearer (not query, cookie or other schemes)", async () => {
    const t = asUser("user");
    expect(await outcome(requireUser(req("/api/vision"), opts))).toBe("401 missing_token");
    expect(await outcome(requireUser(req(`/api/vision?access_token=${t.token}`), opts))).toBe("401 missing_token");
    expect(await outcome(requireUser(req("/api/vision", undefined, { cookie: `sb-access-token=${t.token}` }), opts))).toBe("401 missing_token");
    expect(await outcome(requireUser(req("/api/vision", undefined, { authorization: `Basic ${t.token}` }), opts))).toBe("401 missing_token");
    expect(() => bearerToken(req("/x", "a.b"))).toThrow(AuthError);
  });

  it("rejects a forged signature (payload tampered to another user's sub)", async () => {
    const member = asUser("user");
    const owner = asUser("super_admin");
    const [h, , s] = member.token.split(".");
    const forged = `${h}.${b64({ ...member.claims, sub: owner.claims.sub })}.${s}`;
    expect(await outcome(requireSuperAdmin(req("/api/console/agents", forged), opts))).toBe("401 invalid_token");
  });

  it("rejects HS256 (even signed with the public key), alg none and another project's key — by itself", async () => {
    const t = asUser("user");
    const hsHeader = b64({ alg: "HS256", typ: "JWT", kid: sb.keys()[0]!.kid });
    const hsBody = b64(t.claims);
    const hs = `${hsHeader}.${hsBody}.${createHmac("sha256", PUBLISHABLE).update(`${hsHeader}.${hsBody}`).digest("base64url")}`;
    const none = sb.mint({}, { alg: "none" }).token;
    const foreign = sb.mint({}, { key: sb.foreign() }).token;
    const env = readAuthEnv(ENV) as AuthEnv;
    for (const bad of [hs, none, foreign]) {
      expect(await outcome(requireUser(req("/api/vision", bad), opts))).toBe("401 invalid_token");
      // The guard itself rejects it, without relying on PostgREST later.
      expect(await outcome(verifyAccessToken(bad, env, opts.deps))).toBe("401 invalid_token");
    }
  });

  it("rejects a key whose JWK type doesn't match the header alg (RS256 header on an EC key)", async () => {
    const ec = sb.keys()[0]!;
    const t = sb.mint({}, { alg: "RS256", kid: ec.kid });
    expect(await outcome(requireUser(req("/api/vision", t.token), opts))).toBe("401 invalid_token");
  });

  it("rejects the wrong issuer, the wrong audience, anon tokens and anonymous users", async () => {
    const cases = [
      sb.mint({}, { iss: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co/auth/v1" }),
      sb.mint({ aud: "someone-else" }),
      sb.mint({ role: "anon", aud: "anon" }),
      sb.mint({ role: "service" + "_role" }),
      sb.mint({ is_anonymous: true }),
      sb.mint({ sub: "not-a-uuid" }),
    ];
    for (const c of cases) {
      sb.profiles.set(c.claims.sub, "super_admin");
      expect(await outcome(requireUser(req("/api/vision", c.token), opts))).toBe("401 invalid_token");
    }
  });

  it("rejects an expired token", async () => {
    const t = asUser("user", { exp: sb.now() - 1 });
    expect(await outcome(requireUser(req("/api/vision", t.token), opts))).toBe("401 token_expired");
  });

  it("caches the JWKS and picks up a rotated key with one refetch (after the 60 s guard)", async () => {
    const t = asUser("user");
    for (let i = 0; i < 5; i++) await requireUser(req("/api/vision", t.token), opts);
    expect(sb.calls.jwks).toBe(1);
    sb.rotate();
    const rotated = asUser("user");
    expect(await outcome(requireUser(req("/api/vision", rotated.token), opts))).toBe("401 invalid_token"); // within 60 s: no refetch
    expect(sb.calls.jwks).toBe(1);
    sb.advance(61);
    expect(await outcome(requireUser(req("/api/vision", rotated.token), opts))).toBe("ok");
    expect(sb.calls.jwks).toBe(2);
  });
});

describe("function guard: roles from profiles", () => {
  it("user may use requireUser but not requireSuperAdmin; super_admin may use both", async () => {
    const member = asUser("user");
    const owner = asUser("super_admin");
    expect(await outcome(requireUser(req("/api/vision", member.token), opts))).toBe("ok");
    expect(await outcome(requireSuperAdmin(req("/api/console/agents", member.token), opts))).toBe("403 forbidden");
    expect((await requireSuperAdmin(req("/api/console/agents", owner.token), opts)).role).toBe("super_admin");
  });

  it("ignores roles in user_metadata, app_metadata, custom claims and headers", async () => {
    const sneaky = asUser("user", { user_metadata: { role: "super_admin" }, app_metadata: { role: "super_admin" }, ...{ app_role: "super_admin" } });
    const r = req("/api/console/agents", sneaky.token, { "x-role": "super_admin", "x-user-role": "super_admin" });
    expect(await outcome(requireSuperAdmin(r, opts))).toBe("403 forbidden");
  });

  it("demotion applies on the next request", async () => {
    const owner = asUser("super_admin");
    expect(await outcome(requireSuperAdmin(req("/api/console/agents", owner.token), opts))).toBe("ok");
    sb.profiles.set(owner.claims.sub, "user");
    expect(await outcome(requireSuperAdmin(req("/api/console/agents", owner.token), opts))).toBe("403 forbidden");
  });

  it("no profile row → 403 no_profile; unknown role value → 403 forbidden", async () => {
    expect(await outcome(requireUser(req("/api/vision", sb.mint().token), opts))).toBe("403 no_profile");
    const odd = sb.mint(); sb.profiles.set(odd.claims.sub, "admin");
    expect(await outcome(requireUser(req("/api/vision", odd.token), opts))).toBe("403 forbidden");
  });

  it("sends only the publishable key and the caller's own token to Supabase", async () => {
    const t = asUser("super_admin");
    await requireSuperAdmin(req("/api/console/agents", t.token), opts);
    expect(sb.calls.rest).toHaveLength(1);
    expect(sb.calls.rest[0]!.get("apikey")).toBe(PUBLISHABLE);
    expect(sb.calls.rest[0]!.get("authorization")).toBe(`Bearer ${t.token}`);
    const src = readFileSync(new URL("../../netlify/functions/_shared/auth.ts", import.meta.url), "utf8");
    expect(src).not.toMatch(new RegExp(["service" + "_role", "sb_" + "secret_", "SUPABASE_" + "SECRET", "SERVICE" + "_ROLE"].join("|")));
  });
});

describe("function guard: fail closed and error shape", () => {
  it("Supabase REST down → 503 auth_unavailable with a generic body and no-store headers", async () => {
    const t = asUser("user");
    sb.setDown("rest");
    const err = await requireUser(req("/api/vision", t.token), opts).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AuthError);
    const res = authErrorResponse(err);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: { code: "auth_unavailable", message: "Sign-in is unavailable right now." } });
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
  });

  it("JWKS unreachable → 503; unknown errors → 503 without details", async () => {
    sb.setDown("jwks");
    expect(await outcome(requireUser(req("/api/vision", sb.mint().token), opts))).toBe("503 auth_unavailable");
    const res = authErrorResponse(new Error("secret upstream detail"));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("secret upstream detail");
  });

  it("401 responses carry WWW-Authenticate and never echo the token", async () => {
    const t = asUser("user", { exp: sb.now() - 5 });
    const res = authErrorResponse(await requireUser(req("/api/vision", t.token), opts).catch((e: unknown) => e));
    expect(res.status).toBe(401);
    expect(res.headers.get("www-authenticate")).toMatch(/^Bearer /);
    const text = await res.text();
    expect(text).not.toContain(t.token.split(".")[1]!);
    expect(JSON.parse(text)).toEqual({ error: { code: "token_expired", message: "Please sign in again." } });
  });
});

describe("function guard: not configured", () => {
  it("SUPABASE_URL or the key unset → 503 auth_not_configured before reading the token", async () => {
    for (const env of [{}, { SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }, { SUPABASE_URL }, { SUPABASE_URL: " ", SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }]) {
      expect(await outcome(requireUser(req("/api/vision"), { env, deps: opts.deps }))).toBe("503 auth_not_configured");
    }
    const res = authErrorResponse(new AuthError("auth_not_configured"));
    expect(res.status).toBe(503);
    expect((await res.json() as { error: { code: string } }).error.code).toBe("auth_not_configured");
  });

  it("refuses a URL that isn't an https origin and any key that isn't a publishable key", async () => {
    const bad = [
      { SUPABASE_URL: "http://abcdefghijklmnopqrst.supabase.co", SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE },
      { SUPABASE_URL: `${SUPABASE_URL}/rest/v1`, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE },
      { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: "sb_" + "secret_PLACEHOLDER" },
      { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: `x.${b64({ role: "service" + "_role" })}.y` },
    ];
    for (const env of bad) expect(() => readAuthEnv(env)).toThrow(AuthError);
    expect(readAuthEnv({ SUPABASE_URL: `${SUPABASE_URL}/`, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }).SUPABASE_URL).toBe(SUPABASE_URL);
    expect(isPublishableKey(`x.${b64({ role: "anon" })}.y`)).toBe(true);
  });

  it("a project still on a shared-secret signing key (empty JWKS) → 503 auth_not_configured", async () => {
    sb.setEmptyJwks(true);
    expect(await outcome(requireUser(req("/api/vision", sb.mint().token), opts))).toBe("503 auth_not_configured");
  });
});

describe("Approve: recent sign-in (requireRecentSuperAdmin)", () => {
  const approve = (token: string, h: Record<string, string> = {}) =>
    req("/api/console/proposals/p_1/approve", token, { origin: SITE, "sec-fetch-site": "same-origin", "x-pb-console": "1", ...h }, { method: "POST" });
  const owner = (amr: unknown, extra: Partial<Claims> = {}) => asUser("super_admin", { amr: amr as Claims["amr"], ...extra }).token;

  it("allows a password or Google sign-in from the last 5 minutes", async () => {
    expect(await outcome(requireRecentSuperAdmin(approve(owner([{ method: "password", timestamp: sb.now() - 60 }])), opts))).toBe("ok");
    expect(await outcome(requireRecentSuperAdmin(approve(owner([{ method: "oauth", timestamp: sb.now() - 299 }])), opts))).toBe("ok");
  });

  it("stale or missing sign-in time → 401 reauth_required", async () => {
    const stale = [
      [{ method: "password", timestamp: sb.now() - 301 }],
      [{ method: "password", timestamp: sb.now() - 3600 }, { method: "otp", timestamp: sb.now() }], // only password/oauth count
      ["password"],                                                                                 // no timestamps
      [],
      [{ method: "password", timestamp: sb.now() + 3600 }],                                          // future: fail closed
    ];
    for (const amr of stale) expect(await outcome(requireRecentSuperAdmin(approve(owner(amr)), opts))).toBe("401 reauth_required");
  });

  it("the same token becomes stale as time passes", async () => {
    const t = owner([{ method: "password", timestamp: sb.now() }]);
    expect(await outcome(requireRecentSuperAdmin(approve(t), opts))).toBe("ok");
    sb.advance(301);
    expect(await outcome(requireRecentSuperAdmin(approve(t), opts))).toBe("401 reauth_required");
  });

  it("a freshly signed-in user is still not a super_admin", async () => {
    const t = asUser("user", { amr: [{ method: "password", timestamp: sb.now() }] });
    expect(await outcome(requireRecentSuperAdmin(approve(t.token), opts))).toBe("403 forbidden");
  });

  it("request checks run before any Supabase call (403 csrf_failed; wrong method 405)", async () => {
    const t = owner([{ method: "password", timestamp: sb.now() }]);
    const forged = [
      approve(t, { "sec-fetch-site": "cross-site" }),
      approve(t, { "sec-fetch-site": "same-site" }),
      approve(t, { origin: "https://evil.example" }),
      approve(t, { "x-pb-console": "" }),
      req("/api/console/proposals/p_1/approve", t, { origin: SITE, "sec-fetch-site": "same-origin" }, { method: "POST" }), // no x-pb-console
    ];
    for (const r of forged) {
      expect(await outcome(requireRecentSuperAdmin(r, opts))).toBe("403 csrf_failed");
      expect(await outcome(requireConsoleWrite(r, opts))).toBe("403 csrf_failed");
    }
    const get = req("/api/console/proposals/p_1/approve", t, { origin: SITE, "x-pb-console": "1" });
    expect(await outcome(requireRecentSuperAdmin(get, opts))).toBe("405 method_not_allowed");
    const res = authErrorResponse(new AuthError("method_not_allowed"));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
    expect(sb.calls.rest).toHaveLength(0);
    expect(sb.calls.jwks).toBe(0);
    expect(() => checkConsoleRequest(approve(t))).not.toThrow(); // origin defaults to the request's own origin
  });

  it("optional aal2 (MFA) when the lead turns it on", async () => {
    const aal1 = owner([{ method: "password", timestamp: sb.now() }]);
    expect(await outcome(requireRecentSuperAdmin(approve(aal1), { ...opts, requireAal2: true }))).toBe("403 mfa_required");
    const aal2 = owner([{ method: "password", timestamp: sb.now() }, { method: "totp", timestamp: sb.now() }], { aal: "aal2" });
    expect(await outcome(requireRecentSuperAdmin(approve(aal2), { ...opts, requireAal2: true }))).toBe("ok");
  });

  it("not configured wins over everything else", async () => {
    expect(await outcome(requireRecentSuperAdmin(approve("a.b.c"), { env: {}, deps: opts.deps }))).toBe("503 auth_not_configured");
  });

  it("lastSignInAt picks the latest password/oauth entry", () => {
    expect(lastSignInAt({ amr: [{ method: "oauth", timestamp: 10 }, { method: "password", timestamp: 20 }, { method: "otp", timestamp: 99 }] } as Claims)).toBe(20);
    expect(lastSignInAt({ amr: ["password"] } as Claims)).toBeNull();
  });
});

describe("browser config (src/lib/supabase.ts)", () => {
  it("returns null when VITE_SUPABASE_* is unset or unusable, so the UI shows 'not set up'", () => {
    expect(readBrowserConfig({})).toBeNull();
    expect(readBrowserConfig({ VITE_SUPABASE_URL: SUPABASE_URL })).toBeNull();
    expect(readBrowserConfig({ VITE_SUPABASE_URL: "http://abcdefghijklmnopqrst.supabase.co", VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE })).toBeNull();
    expect(readBrowserConfig({ VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: "sb_" + "secret_PLACEHOLDER" })).toBeNull();
    expect(readBrowserConfig({ VITE_SUPABASE_URL: `${SUPABASE_URL}/`, VITE_SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE }))
      .toEqual({ url: SUPABASE_URL, publishableKey: PUBLISHABLE });
  });
});

describe("sign-in copy and validation (src/auth/messages.ts)", () => {
  it("maps Supabase errors to design copy, never raw messages", () => {
    expect(messageForError({ code: "invalid_credentials", status: 400 }, true, "sign-in")).toEqual({ target: "password", text: COPY.invalidCredentials });
    expect(messageForError({ code: "invalid_credentials", status: 400 }, true, "reauth").text).toBe(COPY.reauthFailed);
    expect(messageForError({ code: "email_not_confirmed", status: 400 }, true)).toMatchObject({ text: COPY.emailNotConfirmed, resend: true });
    expect(messageForError({ code: "over_email_send_rate_limit", status: 429 }, true).text).toBe(COPY.tooManyTries);
    expect(messageForError({ code: "otp_expired", status: 403 }, true).text).toBe(COPY.linkExpired);
    expect(messageForError({ name: "AuthRetryableFetchError", status: 0 }, true).text).toBe(COPY.unavailable);
    expect(messageForError({ code: "something_new", message: "raw detail" }, true).text).toBe(COPY.generic);
    expect(messageForError({ code: "invalid_credentials" }, false).text).toBe(COPY.offline);
  });

  it(`requires at least ${MIN_PASSWORD_LENGTH} characters and a plausible email`, () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(validateNewPassword("1234567")?.text).toBe("Use at least 8 characters.");
    expect(validateNewPassword("12345678")).toBeNull();
    expect(validateEmail("")?.target).toBe("email");
    expect(validateEmail("name@example")?.text).toBe(COPY.emailInvalid);
    expect(validateEmail(" name@example.com ")).toBeNull();
  });

  it("sign-up and reset confirmations never depend on whether the account exists", () => {
    expect(COPY.resetSent("a@example.com")).toBe("If an account exists for a@example.com, we've sent a reset link.");
  });
});

describe("auth landing links (src/auth/links.ts)", () => {
  const O = "https://pocketbartender.example";
  it("recognises only the three landing paths", () => {
    expect(authPageFor("/auth/callback")).toBe("callback");
    expect(authPageFor("/auth/confirm/")).toBe("confirm");
    expect(authPageFor("/auth/reset")).toBe("reset");
    expect(authPageFor("/auth/other")).toBeNull();
  });

  it("parses PKCE codes, token hashes, cancels and errors", () => {
    expect(parseAuthLink(`${O}/auth/callback?code=abc123def&sb_flow_id=flow123`, "callback")).toEqual({ kind: "code", code: "abc123def", flowId: "flow123" });
    expect(parseAuthLink(`${O}/auth/confirm?token_hash=pkce_abcdef&type=signup`, "confirm")).toEqual({ kind: "token_hash", tokenHash: "pkce_abcdef", type: "signup" });
    expect(parseAuthLink(`${O}/auth/reset?token_hash=abcdef12&type=recovery`, "reset")).toMatchObject({ kind: "token_hash", type: "recovery" });
    expect(parseAuthLink(`${O}/auth/callback?error=access_denied&error_description=cancelled`, "callback")).toEqual({ kind: "cancelled" });
    expect(parseAuthLink(`${O}/auth/confirm#error=access_denied&error_code=otp_expired`, "confirm")).toEqual({ kind: "error", expired: true });
    expect(parseAuthLink(`${O}/auth/confirm`, "confirm")).toEqual({ kind: "none" });
  });

  it("refuses the wrong link type on each page and malformed tokens", () => {
    expect(parseAuthLink(`${O}/auth/confirm?token_hash=abcdef12&type=recovery`, "confirm").kind).toBe("error");
    expect(parseAuthLink(`${O}/auth/reset?token_hash=abcdef12&type=signup`, "reset").kind).toBe("error");
    expect(parseAuthLink(`${O}/auth/reset?token_hash=${encodeURIComponent("<script>")}&type=recovery`, "reset").kind).toBe("error");
  });

  it("only returns to same-site app paths after sign-in", () => {
    for (const bad of ["https://evil.example/", "//evil.example", "/\\evil.example", "/auth/callback", "/api/x", "javascript:alert(1)", 42, null]) {
      expect(safeNextPath(bad)).toBe("/");
    }
    expect(safeNextPath("/console/proposals/p_1")).toBe("/console/proposals/p_1");
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    rememberNext(storage, "/snap");
    expect(takeNext(storage)).toBe("/snap");
    expect(takeNext(storage)).toBe("/"); // used once
  });
});

describe("Round B gaps (Vera, Pip): verifyAccessToken directly", () => {
  const env = () => readAuthEnv(ENV) as AuthEnv;
  const flip = (seg: string, at = 5) => {
    const b = Buffer.from(seg, "base64url");
    b[at % b.length] = (b[at % b.length] ?? 0) ^ 0x01;
    return b.toString("base64url");
  };

  it("rejects a flipped signature byte (ES256) and a bad RS256 signature", async () => {
    const es = sb.mint();
    const [h, p, s] = es.token.split(".");
    expect(await outcome(verifyAccessToken(`${h}.${p}.${flip(s!)}`, env(), opts.deps))).toBe("401 invalid_token");
    const rsKey = sb.keys().find((k) => k.alg === "RS256")!;
    const rs = sb.mint({}, { key: rsKey });
    const [rh, rp, rsig] = rs.token.split(".");
    expect(await outcome(verifyAccessToken(rs.token, env(), opts.deps))).toBe("ok");
    expect(await outcome(verifyAccessToken(`${rh}.${rp}.${flip(rsig!, 100)}`, env(), opts.deps))).toBe("401 invalid_token");
    // An RS256 header pointing at the RSA key but signed by another RSA key.
    const other = newKey("RS256");
    const data = `${rh}.${rp}`;
    expect(await outcome(verifyAccessToken(`${data}.${sigOf(other, data)}`, env(), opts.deps))).toBe("401 invalid_token");
  });

  it("rejects a tampered payload (role elevated in app_metadata, sub kept)", async () => {
    const t = sb.mint();
    const [h, , s] = t.token.split(".");
    const tampered = `${h}.${b64({ ...t.claims, app_metadata: { role: "super_admin" }, exp: sb.now() + 99999 })}.${s}`;
    expect(await outcome(verifyAccessToken(tampered, env(), opts.deps))).toBe("401 invalid_token");
  });

  it("nbf: now+31 rejected, now+29 accepted, non-number rejected; exp missing or not a number → invalid_token", async () => {
    expect(await outcome(verifyAccessToken(sb.mint({ nbf: sb.now() + 31 }).token, env(), opts.deps))).toBe("401 invalid_token");
    expect(await outcome(verifyAccessToken(sb.mint({ nbf: sb.now() + 29 }).token, env(), opts.deps))).toBe("ok");
    expect(await outcome(verifyAccessToken(sb.mint({ nbf: "soon" } as unknown as Partial<Claims>).token, env(), opts.deps))).toBe("401 invalid_token");
    expect(await outcome(verifyAccessToken(sb.mint({ exp: undefined }).token, env(), opts.deps))).toBe("401 invalid_token");
    expect(await outcome(verifyAccessToken(sb.mint({ exp: "never" } as unknown as Partial<Claims>).token, env(), opts.deps))).toBe("401 invalid_token");
  });
});

describe("Round B gaps (Vera, Pip): readRole edge cases", () => {
  const sub = "11111111-1111-4111-8111-111111111111";
  const env = () => readAuthEnv(ENV) as AuthEnv;
  const withRest = (respond: (signal: AbortSignal | undefined) => Promise<Response>): AuthDeps => ({
    ...opts.deps, timeoutMs: 50,
    fetch: (async (_input: RequestInfo | URL, init?: RequestInit) => respond(init?.signal ?? undefined)) as typeof fetch,
  });
  const role = (d: AuthDeps) => outcome(readRole("a.b.c", sub, env(), d));
  const json = (body: string, status = 200) => Promise.resolve(new Response(body, { status, headers: { "content-type": "application/json" } }));

  it("more than one row → 403 no_profile; zero rows → 403 no_profile", async () => {
    expect(await role(withRest(() => json(JSON.stringify([{ role: "super_admin" }, { role: "super_admin" }]))))).toBe("403 no_profile");
    expect(await role(withRest(() => json("[]")))).toBe("403 no_profile");
  });

  it("PostgREST 401 → 401 invalid_token; 5xx → 503", async () => {
    expect(await role(withRest(() => json('{"code":"PGRST301"}', 401)))).toBe("401 invalid_token");
    expect(await role(withRest(() => json("{}", 502)))).toBe("503 auth_unavailable");
  });

  it("non-JSON or non-array bodies → 503 auth_unavailable (fail closed, never 'allow')", async () => {
    expect(await role(withRest(() => json("<html>proxy error</html>")))).toBe("503 auth_unavailable");
    expect(await role(withRest(() => json('{"role":"super_admin"}')))).toBe("503 auth_unavailable");
    expect(await role(withRest(() => json("null")))).toBe("503 auth_unavailable");
  });

  it("a hung request times out → 503 auth_unavailable", async () => {
    const hang = (signal: AbortSignal | undefined) => new Promise<Response>((_, reject) => {
      signal?.addEventListener("abort", () => reject(signal.reason as Error));
    });
    expect(await role(withRest(hang))).toBe("503 auth_unavailable");
  });

  it("role values other than user/super_admin → 403 forbidden", async () => {
    expect(await role(withRest(() => json('[{"role":"admin"}]')))).toBe("403 forbidden");
    expect(await role(withRest(() => json("[{}]")))).toBe("403 forbidden");
  });
});

describe("Round B: contract parity and console write guard", () => {
  it("re-exports the contract's AUTH_ERROR_CODES and uses ERROR_STATUS for every code", () => {
    expect(AUTH_ERROR_CODES).toBe(CONTRACT_AUTH_CODES);
    for (const c of AUTH_ERROR_CODES) expect(new AuthError(c).status).toBe(ERROR_STATUS[c]);
    expect(new AuthError("csrf_failed").status).toBe(403);
  });

  it("requireConsoleWrite: request checks + super_admin, no recency needed", async () => {
    const write = (token: string) => req("/api/console/chat", token, { origin: SITE, "sec-fetch-site": "same-origin", "x-pb-console": "1" }, { method: "POST" });
    const old = asUser("super_admin", { amr: [{ method: "password", timestamp: sb.now() - 7200 }] });
    expect(await outcome(requireConsoleWrite(write(old.token), opts))).toBe("ok");
    expect(await outcome(requireRecentSuperAdmin(write(old.token), opts))).toBe("401 reauth_required");
    expect(await outcome(requireConsoleWrite(write(asUser("user").token), opts))).toBe("403 forbidden");
    expect(await outcome(requireConsoleWrite(write("x.y.z"), { env: {}, deps: opts.deps }))).toBe("503 auth_not_configured");
  });

  it("csrf_failed responses use the contract shape and no-store", async () => {
    const res = authErrorResponse(new AuthError("csrf_failed"));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect((await res.json() as { error: { code: string } }).error.code).toBe("csrf_failed");
  });
});

describe("Round B: browser config and apiFetch (src/lib/supabase.ts)", () => {
  it("accepts a legacy anon JWT as the public key; refuses a legacy service JWT", () => {
    const anon = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase", ref: "abcdefghijklmnopqrst", role: "anon" })}.sig`;
    const svc = `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase", role: "service" + "_role" })}.sig`;
    expect(readBrowserConfig({ VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: anon })).toEqual({ url: SUPABASE_URL, publishableKey: anon });
    expect(readBrowserConfig({ VITE_SUPABASE_URL: SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: svc })).toBeNull();
    expect(isPublishableKey("not.a.jwt")).toBe(false);
  });

  it("never attaches the token to public /api/drinks/*; attaches it to signed-in routes", async () => {
    const sent: { path: string; auth: string | null }[] = [];
    const deps = {
      getToken: () => Promise.resolve("header.payload.signature"),
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        sent.push({ path: String(input), auth: new Headers(init?.headers).get("authorization") });
        return new Response("{}");
      }) as typeof fetch,
    };
    await apiFetch("/api/drinks/popular", {}, deps);
    await apiFetch("/api/drinks?ids=1", { headers: { Authorization: "Bearer smuggled" } }, deps);
    await apiFetch("/api/vision", { method: "POST" }, deps);
    await apiFetch("/api/drinks/../vision", {}, deps); // normalises to /api/vision: needs the token
    expect(sent.map((x) => x.auth)).toEqual([null, null, "Bearer header.payload.signature", "Bearer header.payload.signature"]);
    for (const bad of ["https://evil.example/api/vision", "//evil.example/api/x", "/\\evil.example/api/x", "/apix", "api/vision"]) {
      await expect(apiFetch(bad, {}, deps)).rejects.toThrow(/only calls \/api/);
    }
    expect(apiPathname("/api/x/../y")).toBe("/api/y");
    expect(isPublicApiPath("/api/drinks")).toBe(true);
    expect(isPublicApiPath("/api/drinksx")).toBe(false);
  });
});

describe("Round B: links and copy", () => {
  it("safeNextPath refuses encoded and case variants that could turn into another site or an auth/api path", () => {
    for (const bad of ["/%2F/evil.example", "/%2Fevil.example", "/%5Cevil.example", "/%5cevil.example", "/%09/evil.example",
      "/%0a/evil.example", "/\t/evil.example", "/%E0%A4%A", "/%2fauth/callback".slice(3) /* "auth/callback": relative */, "/AUTH/callback",
      "/%61uth/callback", "/Api/vision", "/" + "a".repeat(200)]) {
      expect(safeNextPath(bad), bad).toBe("/");
    }
    expect(safeNextPath("/drinks/11007?from=home")).toBe("/drinks/11007?from=home");
    expect(safeNextPath("/search?q=gin%20fizz")).toBe("/search?q=gin%20fizz");
  });

  it("honest copy: a link opened in another browser is not called expired; same-password copy is exact", () => {
    for (const code of ["pkce_code_verifier_not_found", "bad_code_verifier"]) {
      expect(messageForError({ code, status: 400 }, true)).toMatchObject({ text: COPY.confirmOtherBrowser, otherBrowser: true });
    }
    expect(messageForError({ code: "flow_state_not_found", status: 404 }, true).text).toBe(COPY.linkExpired);
    expect(messageForError({ code: "same_password", status: 422 }, true).text).toBe("That's your current password. Choose a different one.");
    expect(COPY.checkEmail("a@example.com")).toContain("this device");
    expect(Object.values(BUSY)).toEqual(["Signing in…", "Creating account…", "Sending…", "Saving…", "Confirming…"]);
  });
});

describe("Wave 3 fixes: sheet behaviour and copy (Wren, Sable, Kit)", () => {
  const src = (p: string) => readFileSync(new URL(`../../src/auth/${p}`, import.meta.url), "utf8");

  it("uses Wren's exact other-browser and resend wording; the inline not-confirmed error is unchanged", () => {
    expect(COPY.confirmOtherBrowser).toBe("This link opened in a different browser from the one you signed up in. Go back to Pocket Bartender and sign in. If we still need to confirm your email, we can send a new link.");
    expect(COPY.resetOtherBrowser).toBe("This link opened in a different browser from the one you asked from. Open it in that browser, or send a new link from this browser.");
    expect(COPY.resendBody).toBe("Your email isn't confirmed yet. We can send the link again.");
    expect(messageForError({ code: "email_not_confirmed", status: 400 }, true)).toEqual({ target: "form", text: COPY.emailNotConfirmed, resend: true });
    expect(COPY.emailNotConfirmed).toBe("Confirm your email first. We can send the link again.");
  });

  it("has no raw \"Sign in\" label in the sheet or landing pages (one COPY.signIn string)", () => {
    expect(COPY.signIn).toBe("Sign in");
    for (const file of ["sheet.ts", "pages.ts"]) expect(src(file), file).not.toMatch(/["']Sign in["']/);
  });

  it("the confirm page's other-browser end state also says the tab can be closed", () => {
    const pages = src("pages.ts");
    const i = pages.indexOf("end(COPY.confirmOtherBrowser");
    expect(i).toBeGreaterThan(-1);
    expect(pages.slice(i, i + 400)).toContain("COPY.confirmOutside");
  });

  it("unlocks Continue with Google when the page comes back from the back/forward cache, and cleans up on destroy", () => {
    const sheet = src("sheet.ts");
    expect(sheet).toMatch(/window\.addEventListener\("pageshow", onPageShow\)/);
    expect(sheet).toMatch(/window\.removeEventListener\("pageshow", onPageShow\)/);
    expect(sheet).toMatch(/if \(!e\.persisted \|\| !googleUnlock\) return;/);
    expect(sheet).toMatch(/googleUnlock = unlock;/);
  });

  it("reauth mode: 'Confirm it's you', reauth wording for wrong passwords, email read-only when known", () => {
    const sheet = src("sheet.ts");
    expect(COPY.reauthTitle).toBe("Confirm it's you");
    expect(sheet).toMatch(/reauth: COPY\.reauthTitle/);
    expect(sheet).toMatch(/readOnly: reauth && !!email/);
    expect(sheet).toMatch(/emailF\.input\.readOnly = true/);
    expect(sheet).not.toMatch(/messageForError\(e, online\(\), "sign-in"\)/); // network errors keep the reauth context too
  });

  it("invalid fields don't shift the layout: 1 px border plus an inset ring; no no-op forced-color-adjust on the G", () => {
    const css = src("auth.css");
    expect(css).toMatch(/\.auth-input\[aria-invalid="true"\] \{ border-color: var\(--color-danger\); box-shadow: inset 0 0 0 1px var\(--color-danger\); \}/);
    expect(css).not.toMatch(/border: 2px/);
    expect(css).not.toMatch(/forced-color-adjust/);
  });
});
