// Production-shaped auth guard for Pocket Bartender's Netlify Functions (decision D7).
// Every function calls authorize() first; Approve calls approveGuard().
// What it does, in order:
//   1. Takes the Supabase access token ONLY from `Authorization: Bearer …` (never a cookie, query or body).
//   2. Verifies the JWT against the project's JWKS (`<SUPABASE_URL>/auth/v1/.well-known/jwks.json`), cached
//      10 minutes like supabase-js (JWKS_TTL). Only asymmetric ES256/RS256 tokens are accepted.
//      This mirrors supabase-js `auth.getClaims(jwt)` (see ../docs/jwt-verification-in-functions.md),
//      without the dependency, so the example runs with no packages.
//   3. Reads the caller's role server-side from `public.profiles` with the caller's OWN token
//      (`apikey: <publishable key>`, `Authorization: Bearer <token>`), so RLS returns only their row.
//      Any role in user_metadata / app_metadata / custom claims is ignored.
//   4. Fails closed: anything unexpected is 401/403/503, never "allow".
// Only SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY are used. No secret key exists in this code path.

export type Role = "user" | "super_admin";
export type AmrEntry = { method: string; timestamp: number };
export type Claims = {
  sub: string; exp: number; iat?: number; iss: string; aud: string | string[]; role: string;
  aal?: string; session_id?: string; amr?: (AmrEntry | string)[];
  user_metadata?: Record<string, unknown>; app_metadata?: Record<string, unknown>;
};
export type Env = { SUPABASE_URL: string; SUPABASE_PUBLISHABLE_KEY: string };
export type Deps = { fetch: typeof fetch; nowS: () => number };

export class AuthError extends Error {
  status: 401 | 403 | 503; code: string;
  constructor(status: 401 | 403 | 503, code: string) { super(code); this.status = status; this.code = code; }
}

/** Which roles may call which route prefix. Default deny: a route not listed here is refused. */
export const ROUTE_ROLES: [prefix: string, roles: Role[]][] = [
  ["/api/console/", ["super_admin"]],
  ["/api/drinks/", ["user", "super_admin"]],
  ["/api/vision", ["user", "super_admin"]],
];

const ALGS: Record<string, { importParams: AlgorithmIdentifier | EcKeyImportParams | RsaHashedImportParams; verifyParams: AlgorithmIdentifier | EcdsaParams }> = {
  ES256: { importParams: { name: "ECDSA", namedCurve: "P-256" }, verifyParams: { name: "ECDSA", hash: "SHA-256" } },
  RS256: { importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, verifyParams: { name: "RSASSA-PKCS1-v1_5" } },
};
const JWKS_TTL_S = 10 * 60;          // same as supabase-js JWKS_TTL
const JWKS_REFETCH_MIN_S = 60;        // unknown kid (key rotation) → refetch at most once a minute
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

let jwksCache: { url: string; keys: JsonWebKey[]; fetchedAt: number } | null = null;
export const resetJwksCache = () => { jwksCache = null; };

const b64 = (s: string) => Buffer.from(s, "base64url");
const json = (s: string) => { try { return JSON.parse(b64(s).toString("utf8")); } catch { return null; } };

async function findKey(kid: string, env: Env, deps: Deps): Promise<(JsonWebKey & { kid?: string }) | null> {
  const url = `${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`;
  const now = deps.nowS();
  const fresh = jwksCache && jwksCache.url === url && now - jwksCache.fetchedAt < JWKS_TTL_S;
  let key = fresh ? jwksCache!.keys.find((k: any) => k.kid === kid) : undefined;
  if (key) return key;
  if (fresh && now - jwksCache!.fetchedAt < JWKS_REFETCH_MIN_S) return null; // don't let bad kids hammer JWKS
  let res: Response;
  try { res = await deps.fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(5000) }); }
  catch { throw new AuthError(503, "auth_unavailable"); }
  if (!res.ok) throw new AuthError(503, "auth_unavailable");
  const body = await res.json().catch(() => null) as { keys?: JsonWebKey[] } | null;
  if (!body || !Array.isArray(body.keys)) throw new AuthError(503, "auth_unavailable");
  jwksCache = { url, keys: body.keys, fetchedAt: now };
  return body.keys.find((k: any) => k.kid === kid) ?? null;
}

export function bearer(req: Request): string {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/.exec(h);
  if (!m) throw new AuthError(401, "missing_token");
  return m[1];
}

export async function verifyAccessToken(token: string, env: Env, deps: Deps): Promise<Claims> {
  const [h, p, s] = token.split(".");
  const header = h ? json(h) : null;
  if (!header || !p || !s) throw new AuthError(401, "invalid_token");
  const alg = ALGS[header.alg];                        // rejects "none", HS256 and anything unexpected
  if (!alg || typeof header.kid !== "string") throw new AuthError(401, "invalid_token");
  const jwk = await findKey(header.kid, env, deps);
  if (!jwk || (jwk.alg && jwk.alg !== header.alg)) throw new AuthError(401, "invalid_token");
  const key = await crypto.subtle.importKey("jwk", jwk, alg.importParams, false, ["verify"]);
  const ok = await crypto.subtle.verify(alg.verifyParams, key, b64(s), new TextEncoder().encode(`${h}.${p}`));
  if (!ok) throw new AuthError(401, "invalid_token");
  const c = json(p) as Claims | null;
  if (!c) throw new AuthError(401, "invalid_token");
  if (typeof c.exp !== "number" || c.exp <= deps.nowS()) throw new AuthError(401, "token_expired");
  if (c.iss !== `${env.SUPABASE_URL}/auth/v1`) throw new AuthError(401, "invalid_token");
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes("authenticated") || c.role !== "authenticated") throw new AuthError(401, "invalid_token"); // no anon tokens
  if (typeof c.sub !== "string" || !UUID.test(c.sub)) throw new AuthError(401, "invalid_token");
  return c;
}

/** Role from public.profiles, read with the caller's own token so RLS applies. Never from the token's metadata. */
export async function readRole(token: string, claims: Claims, env: Env, deps: Deps): Promise<Role> {
  const url = `${env.SUPABASE_URL}/rest/v1/profiles?select=role&id=eq.${encodeURIComponent(claims.sub)}`;
  let res: Response;
  try {
    res = await deps.fetch(url, {
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, Accept: "application/json" },
      signal: AbortSignal.timeout(5000),
    });
  } catch { throw new AuthError(503, "auth_unavailable"); }
  if (res.status === 401) throw new AuthError(401, "invalid_token");
  if (!res.ok) throw new AuthError(503, "auth_unavailable");
  const rows = await res.json().catch(() => null);
  if (!Array.isArray(rows) || rows.length !== 1) throw new AuthError(403, "no_profile");
  const role = rows[0]?.role;
  if (role !== "user" && role !== "super_admin") throw new AuthError(403, "forbidden");
  return role;
}

export async function authorize(req: Request, env: Env, deps: Deps): Promise<{ claims: Claims; role: Role; token: string }> {
  const path = new URL(req.url).pathname;
  const rule = ROUTE_ROLES.find(([prefix]) => path === prefix || path.startsWith(prefix));
  if (!rule) throw new AuthError(403, "forbidden");    // default deny
  const token = bearer(req);
  const claims = await verifyAccessToken(token, env, deps);
  const role = await readRole(token, claims, env, deps);
  if (!rule[1].includes(role)) throw new AuthError(403, "forbidden");
  return { claims, role, token };
}

/** Approve = super_admin + a recent sign-in (amr timestamp) + same-origin request checks. */
export async function approveGuard(req: Request, env: Env, deps: Deps,
  opts: { siteOrigin: string; maxAuthAgeS?: number; requireAal2?: boolean }) {
  // Cheap request checks first, so a forged cross-site request never costs a Supabase call.
  if (req.method !== "POST") throw new AuthError(403, "forbidden");
  const sfs = req.headers.get("sec-fetch-site");
  if (sfs && sfs !== "same-origin") throw new AuthError(403, "forbidden");
  if (req.headers.get("origin") !== opts.siteOrigin) throw new AuthError(403, "forbidden");
  if (req.headers.get("x-pb-console") !== "1") throw new AuthError(403, "forbidden");

  const auth = await authorize(req, env, deps);
  if (auth.role !== "super_admin") throw new AuthError(403, "forbidden");
  const maxAge = opts.maxAuthAgeS ?? 300;
  const signIns = (auth.claims.amr ?? [])
    .filter((e): e is AmrEntry => typeof e === "object" && e !== null && typeof e.timestamp === "number")
    .filter(e => e.method === "password" || e.method === "oauth");
  const last = Math.max(-Infinity, ...signIns.map(e => e.timestamp));
  if (!(deps.nowS() - last <= maxAge)) throw new AuthError(401, "reauth_required"); // also when amr has no timestamps
  if (opts.requireAal2 && auth.claims.aal !== "aal2") throw new AuthError(403, "mfa_required");
  return auth;
}

/** Generic error body: never echoes upstream details. */
export const toResponse = (e: AuthError) =>
  Response.json({ error: { code: e.code, message: e.status === 401 ? "Please sign in again." : e.status === 503 ? "Sign-in is unavailable right now." : "You don't have access to this." } },
    { status: e.status, headers: { "cache-control": "no-store", "x-content-type-options": "nosniff" } });
