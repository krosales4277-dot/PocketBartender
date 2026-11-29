// The shared auth guard for Pocket Bartender's Netlify Functions (D7, as narrowed by D8 #4/#6/#7).
// Ported from knowledge/supabase-auth-engineer/examples/auth-guard.ts (proven by examples 01 and 02);
// tests: tests/unit/auth.test.ts. Design: docs/06-auth-and-roles.md §5 and §7.
//
// Every function that costs money or changes code calls one of these FIRST:
//   requireUser(req)              signed-in account (role user or super_admin)          e.g. /api/vision
//   requireSuperAdmin(req)        super_admin, read from public.profiles                 /api/console/*
//   requireRecentSuperAdmin(req)  Approve: POST + same-origin checks + super_admin + sign-in ≤ 5 min
// and turns a thrown error into a response with authErrorResponse(e).
//
// What it checks, in order (fail closed: anything unexpected is 401/403/503, never "allow"):
//   1. Config: SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY set and sane → else 503 auth_not_configured.
//   2. Token ONLY from `Authorization: Bearer …` (never a cookie, query string or body).
//   3. Signature against the project's JWKS (<SUPABASE_URL>/auth/v1/.well-known/jwks.json, cached 10 min like
//      supabase-js JWKS_TTL; unknown kid → one refetch at most once a minute). ES256/RS256 only: none/HS* refused.
//   4. Claims: exp, iss = SUPABASE_URL + "/auth/v1", aud includes "authenticated", role = "authenticated",
//      sub is a UUID, not an anonymous user.
//   5. Role from public.profiles with the caller's OWN token (apikey = publishable key) so RLS returns only
//      their row, on every request (demotion is instant). Roles in user_metadata, app_metadata, custom
//      claims or request headers are ignored.
// Only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are used. No secret or service key exists in this code path.
// Never log tokens or claims.

export type Role = "user" | "super_admin";
export type AmrEntry = { method: string; timestamp: number };
export interface Claims {
  sub: string; exp: number; iat?: number; nbf?: number; iss: string; aud: string | string[]; role: string;
  aal?: string; session_id?: string; is_anonymous?: boolean; amr?: (AmrEntry | string)[];
  // Present in Supabase tokens but NEVER used for authorization:
  user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown>;
}
export interface AuthEnv { SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY: string }
export interface AuthDeps { fetch: typeof fetch; nowS: () => number }
export interface AuthResult { sub: string; role: Role; claims: Claims; token: string }
export interface GuardOptions { env?: Record<string, string | undefined>; deps?: Partial<AuthDeps> }

export type AuthErrorCode =
  | "missing_token" | "invalid_token" | "token_expired" | "reauth_required"   // 401
  | "forbidden" | "no_profile" | "mfa_required"                                // 403
  | "auth_unavailable" | "auth_not_configured";                                // 503

const STATUS: Record<AuthErrorCode, 401 | 403 | 503> = {
  missing_token: 401, invalid_token: 401, token_expired: 401, reauth_required: 401,
  forbidden: 403, no_profile: 403, mfa_required: 403,
  auth_unavailable: 503, auth_not_configured: 503,
};

// Generic, user-safe copy (docs/design/auth-flows.md). Never echoes upstream details.
const MESSAGES: Record<AuthErrorCode, string> = {
  missing_token: "Please sign in.",
  invalid_token: "Please sign in again.",
  token_expired: "Please sign in again.",
  reauth_required: "Please sign in again to approve changes.",
  forbidden: "You don't have access to this.",
  no_profile: "You don't have access to this.",
  mfa_required: "Please verify with your second factor.",
  auth_unavailable: "Sign-in is unavailable right now.",
  auth_not_configured: "Sign-in isn't set up for this site yet.",
};

export class AuthError extends Error {
  readonly status: 401 | 403 | 503;
  readonly code: AuthErrorCode;
  constructor(code: AuthErrorCode) {
    super(code);
    this.name = "AuthError";
    this.code = code;
    this.status = STATUS[code];
  }
}

export function isAuthError(e: unknown): e is AuthError {
  return e instanceof AuthError;
}

const SECURITY_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

/** Turn any error from the guard into `{ error: { code, message } }`. Unknown errors fail closed as 503. */
export function authErrorResponse(e: unknown): Response {
  const err = isAuthError(e) ? e : new AuthError("auth_unavailable");
  const headers: Record<string, string> = { ...SECURITY_HEADERS };
  if (err.status === 401) headers["www-authenticate"] = `Bearer error="${err.code === "missing_token" ? "invalid_request" : "invalid_token"}"`;
  return new Response(JSON.stringify({ error: { code: err.code, message: MESSAGES[err.code] } }), { status: err.status, headers });
}

// ---------- configuration ----------

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Read and sanity-check the two public values. Throws 503 auth_not_configured when unusable. */
export function readAuthEnv(env: Record<string, string | undefined> = process.env): AuthEnv {
  const rawUrl = env.SUPABASE_URL?.trim();
  const key = env.SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!rawUrl || !key) throw new AuthError("auth_not_configured");
  let url: URL;
  try { url = new URL(rawUrl); } catch { throw new AuthError("auth_not_configured"); }
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.pathname.replace(/\/+$/, "") !== "" || url.search || url.hash || url.username) throw new AuthError("auth_not_configured");
  // Only a publishable key (or a legacy anon JWT) is accepted: refuse anything that could be a secret key.
  if (!isPublishableKey(key)) throw new AuthError("auth_not_configured");
  return { SUPABASE_URL: url.origin, SUPABASE_PUBLISHABLE_KEY: key };
}

export function isPublishableKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3 || !parts[1]) return false;
  const payload = decodeJson(parts[1]) as { role?: unknown } | null;
  return payload?.role === "anon";
}

function deps(opts: GuardOptions): AuthDeps {
  return { fetch: opts.deps?.fetch ?? fetch, nowS: opts.deps?.nowS ?? (() => Math.floor(Date.now() / 1000)) };
}

// ---------- token ----------

type AlgSpec = { importParams: EcKeyImportParams | RsaHashedImportParams; verifyParams: EcdsaParams | AlgorithmIdentifier; kty: string };
const ALGS: Record<string, AlgSpec> = {
  ES256: { importParams: { name: "ECDSA", namedCurve: "P-256" }, verifyParams: { name: "ECDSA", hash: "SHA-256" }, kty: "EC" },
  RS256: { importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, verifyParams: { name: "RSASSA-PKCS1-v1_5" }, kty: "RSA" },
};
const JWKS_TTL_S = 10 * 60;      // same as supabase-js JWKS_TTL
const JWKS_REFETCH_MIN_S = 60;    // unknown kid (key rotation) → refetch at most once a minute
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FETCH_TIMEOUT_MS = 5000;

type Jwk = JsonWebKey & { kid?: string };
let jwksCache: { url: string; keys: Jwk[]; fetchedAt: number } | null = null;
/** Tests only. */
export function resetJwksCache(): void { jwksCache = null; }

function b64urlBytes(s: string): Uint8Array<ArrayBuffer> {
  const buf = Buffer.from(s, "base64url");
  const out = new Uint8Array(new ArrayBuffer(buf.length));
  out.set(buf);
  return out;
}
function decodeJson(s: string): unknown {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) return null;
  try { return JSON.parse(Buffer.from(s, "base64url").toString("utf8")) as unknown; } catch { return null; }
}

async function findKey(kid: string, env: AuthEnv, d: AuthDeps): Promise<Jwk | null> {
  const url = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`;
  const now = d.nowS();
  const cache = jwksCache && jwksCache.url === url && now - jwksCache.fetchedAt < JWKS_TTL_S ? jwksCache : null;
  const hit = cache?.keys.find((k) => k.kid === kid);
  if (hit) return hit;
  if (cache && now - cache.fetchedAt < JWKS_REFETCH_MIN_S) return null; // don't let unknown kids hammer JWKS
  let res: Response;
  try {
    res = await d.fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch { throw new AuthError("auth_unavailable"); }
  if (!res.ok) throw new AuthError("auth_unavailable");
  const body = await res.json().catch(() => null) as { keys?: unknown } | null;
  if (!body || !Array.isArray(body.keys)) throw new AuthError("auth_unavailable");
  const keys = body.keys.filter((k): k is Jwk => typeof k === "object" && k !== null);
  // An empty key set means the project still signs with a shared secret (HS256), which we refuse to accept.
  // That's a setup problem, not the caller's: say so (runbook step "asymmetric JWT signing keys").
  if (keys.length === 0) throw new AuthError("auth_not_configured");
  jwksCache = { url, keys, fetchedAt: now };
  return keys.find((k) => k.kid === kid) ?? null;
}

/** Bearer token from the Authorization header only. */
export function bearerToken(req: Request): string {
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(req.headers.get("authorization") ?? "");
  if (!m?.[1]) throw new AuthError("missing_token");
  return m[1];
}

/** Verify signature and claims locally (like supabase-js getClaims, plus iss/aud/role checks). */
export async function verifyAccessToken(token: string, env: AuthEnv, d: AuthDeps): Promise<Claims> {
  const [h, p, s] = token.split(".");
  if (!h || !p || !s) throw new AuthError("invalid_token");
  const header = decodeJson(h) as { alg?: unknown; kid?: unknown } | null;
  const alg = typeof header?.alg === "string" ? ALGS[header.alg] : undefined; // refuses "none", HS256, anything else
  if (!header || !alg || typeof header.kid !== "string") throw new AuthError("invalid_token");
  const jwk = await findKey(header.kid, env, d);
  if (!jwk || jwk.kty !== alg.kty || (jwk.alg && jwk.alg !== header.alg) || (jwk.use && jwk.use !== "sig")) throw new AuthError("invalid_token");
  // Import only the public-key fields (kid/key_ops/use/alg dropped; alg was checked above).
  // Every public-key field must be a string; a missing one means the key is unusable (fail closed).
  let pub: JsonWebKey;
  if (jwk.kty === "EC") {
    if (typeof jwk.crv !== "string" || typeof jwk.x !== "string" || typeof jwk.y !== "string") throw new AuthError("invalid_token");
    pub = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
  } else {
    if (typeof jwk.n !== "string" || typeof jwk.e !== "string") throw new AuthError("invalid_token");
    pub = { kty: jwk.kty, n: jwk.n, e: jwk.e };
  }
  const ok = await crypto.subtle.importKey("jwk", pub, alg.importParams, false, ["verify"])
    .then((key) => crypto.subtle.verify(alg.verifyParams, key, b64urlBytes(s), new TextEncoder().encode(`${h}.${p}`)))
    .catch(() => false);
  if (!ok) throw new AuthError("invalid_token");

  const c = decodeJson(p) as Partial<Claims> | null;
  if (!c || typeof c !== "object") throw new AuthError("invalid_token");
  const now = d.nowS();
  if (typeof c.exp !== "number" || c.exp <= now) throw new AuthError("token_expired");
  if (typeof c.nbf === "number" && c.nbf > now + 30) throw new AuthError("invalid_token");
  if (c.iss !== `${env.SUPABASE_URL}/auth/v1`) throw new AuthError("invalid_token");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes("authenticated") || c.role !== "authenticated") throw new AuthError("invalid_token"); // no anon-key tokens
  if (c.is_anonymous === true) throw new AuthError("invalid_token");                                     // no anonymous sign-ins
  if (typeof c.sub !== "string" || !UUID.test(c.sub)) throw new AuthError("invalid_token");
  return c as Claims;
}

// ---------- role ----------

/** Role from public.profiles, read with the caller's own token so RLS applies. Never from the token. */
export async function readRole(token: string, sub: string, env: AuthEnv, d: AuthDeps): Promise<Role> {
  const url = `${env.SUPABASE_URL}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(sub)}`;
  let res: Response;
  try {
    res = await d.fetch(url, {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, authorization: `Bearer ${token}`, accept: "application/json" },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch { throw new AuthError("auth_unavailable"); }
  if (res.status === 401) throw new AuthError("invalid_token");
  if (!res.ok) throw new AuthError("auth_unavailable");
  const rows = await res.json().catch(() => null) as unknown;
  if (!Array.isArray(rows) || rows.length !== 1) throw new AuthError("no_profile");
  const role = (rows[0] as { role?: unknown } | undefined)?.role;
  if (role !== "user" && role !== "super_admin") throw new AuthError("forbidden");
  return role;
}

// ---------- guards ----------

/** Signed-in account with a profile (user or super_admin). */
export async function requireUser(req: Request, opts: GuardOptions = {}): Promise<AuthResult> {
  const env = readAuthEnv(opts.env);
  const d = deps(opts);
  const token = bearerToken(req);
  const claims = await verifyAccessToken(token, env, d);
  const role = await readRole(token, claims.sub, env, d);
  return { sub: claims.sub, role, claims, token };
}

/** super_admin only (Agents page, chat, jobs, proposals). */
export async function requireSuperAdmin(req: Request, opts: GuardOptions = {}): Promise<AuthResult> {
  const auth = await requireUser(req, opts);
  if (auth.role !== "super_admin") throw new AuthError("forbidden");
  return auth;
}

/**
 * Cheap same-origin checks for state-changing console requests (run before any Supabase call):
 * POST, Sec-Fetch-Site same-origin when sent, Origin = site, `x-pb-console: 1`.
 * siteOrigin defaults to the request's own origin (works on production, Deploy Previews and netlify dev).
 */
export function checkConsoleRequest(req: Request, siteOrigin?: string): void {
  if (req.method !== "POST") throw new AuthError("forbidden");
  const sfs = req.headers.get("sec-fetch-site");
  if (sfs && sfs !== "same-origin") throw new AuthError("forbidden");
  if (req.headers.get("origin") !== (siteOrigin ?? new URL(req.url).origin)) throw new AuthError("forbidden");
  if (req.headers.get("x-pb-console") !== "1") throw new AuthError("forbidden");
}

/** Unix seconds of the latest password or Google (oauth) sign-in in the token's amr, or null. */
export function lastSignInAt(claims: Claims): number | null {
  const times = (claims.amr ?? [])
    .filter((e): e is AmrEntry => typeof e === "object" && e !== null && typeof e.timestamp === "number" && Number.isFinite(e.timestamp))
    .filter((e) => e.method === "password" || e.method === "oauth")
    .map((e) => e.timestamp);
  return times.length ? Math.max(...times) : null;
}

export interface RecentOptions extends GuardOptions { siteOrigin?: string; maxAuthAgeS?: number; requireAal2?: boolean }

/** Approve (D4, D8 #7): request checks → super_admin → sign-in within 5 minutes → optional aal2. */
export async function requireRecentSuperAdmin(req: Request, opts: RecentOptions = {}): Promise<AuthResult> {
  readAuthEnv(opts.env); // a misconfigured site says so before anything else
  checkConsoleRequest(req, opts.siteOrigin);
  const auth = await requireSuperAdmin(req, opts);
  const last = lastSignInAt(auth.claims);
  const maxAge = opts.maxAuthAgeS ?? 300;
  const now = deps(opts).nowS();
  // No timestamps, a future timestamp or an old one → sign in again.
  if (last === null || last > now + 30 || now - last > maxAge) throw new AuthError("reauth_required");
  if (opts.requireAal2 && auth.claims.aal !== "aal2") throw new AuthError("mfa_required");
  return auth;
}
