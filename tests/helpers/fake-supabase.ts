// Fake Supabase for function tests: an ES256 JWKS and the profiles endpoint with RLS semantics (only the
// caller's own row, only for a token PostgREST would accept). Pass `fake.fetch` as the guard's deps.fetch.
// Placeholder project values only; no network, no real project.
import { generateKeyPairSync, randomUUID, sign, verify } from "node:crypto";

export const SUPABASE_URL = "https://abcdefghijklmnopqrst.supabase.co";
export const PUBLISHABLE = "sb_publishable_TEST_PLACEHOLDER_NOT_A_REAL_KEY";
export const SITE = "https://pocketbartender.example";

const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString("base64url");

export function createFakeSupabase() {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const kid = randomUUID();
  const roles = new Map<string, "user" | "super_admin">();
  const calls = { jwks: 0, rest: 0 };

  const accept = (authz: string | null): string | null => {
    const [h, p, s] = (authz ?? "").replace(/^Bearer /, "").split(".");
    if (!h || !p || !s) return null;
    const ok = verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"));
    if (!ok) return null;
    const c = JSON.parse(Buffer.from(p, "base64url").toString()) as { sub: string; exp: number };
    return c.exp > Date.now() / 1000 ? c.sub : null;
  };

  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.origin !== SUPABASE_URL) throw new TypeError(`fake-supabase: unexpected host ${url.origin}`);
    if (url.pathname === "/auth/v1/.well-known/jwks.json") {
      calls.jwks++;
      return json(200, { keys: [{ ...publicKey.export({ format: "jwk" }), kid, alg: "ES256", use: "sig" }] });
    }
    if (url.pathname === "/rest/v1/profiles") {
      calls.rest++;
      const headers = new Headers(init?.headers);
      if (headers.get("apikey") !== PUBLISHABLE) return json(401, {});
      const sub = accept(headers.get("authorization"));
      if (!sub) return json(401, {});
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      const role = roles.get(sub);
      return json(200, role && id === sub ? [{ role }] : []);
    }
    return json(404, {});
  };

  /** A signed access token. `signedInAgoS` sets the amr password timestamp (Approve needs ≤ 300 s). */
  function token(opts: { role?: "user" | "super_admin" | null; signedInAgoS?: number; sub?: string } = {}): { token: string; sub: string } {
    const sub = opts.sub ?? randomUUID();
    if (opts.role) roles.set(sub, opts.role);
    const now = Math.floor(Date.now() / 1000);
    const claims = {
      sub, iss: `${SUPABASE_URL}/auth/v1`, aud: "authenticated", role: "authenticated", exp: now + 3600, iat: now,
      amr: [{ method: "password", timestamp: now - (opts.signedInAgoS ?? 60) }], aal: "aal1",
    };
    const head = b64({ alg: "ES256", kid, typ: "JWT" });
    const body = b64(claims);
    const sig = sign("sha256", Buffer.from(`${head}.${body}`), { key: privateKey, dsaEncoding: "ieee-p1363" }).toString("base64url");
    return { token: `${head}.${body}.${sig}`, sub };
  }

  return { fetch: fetchImpl, token, roles, calls, env: { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY: PUBLISHABLE } };
}

/** Headers for a state-changing console request (request checks + bearer). */
export function consoleHeaders(token: string | null, extra: Record<string, string> = {}): Record<string, string> {
  return {
    "content-type": "application/json",
    origin: SITE,
    "sec-fetch-site": "same-origin",
    "x-pb-console": "1",
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  };
}
