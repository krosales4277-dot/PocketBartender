// A local stand-in for the two Supabase endpoints our functions call, following the wire format used by
// supabase-js 2.119.2 (see ../docs/supabase-js-auth-client.md):
//   GET /auth/v1/.well-known/jwks.json           → { keys: [JWK…] }  (public signing keys)
//   GET /rest/v1/profiles?select=role&id=eq.<id>  → [{ role }]        (PostgREST; RLS = only the caller's own row)
// It also mints ES256 access tokens shaped like the getClaims() example response in supabase-js.
// No network, no real project: the URL is http://127.0.0.1:<random port> and the key is a placeholder.
import { createServer, type IncomingHttpHeaders } from "node:http";
import { generateKeyPairSync, sign, verify, randomUUID, type KeyObject } from "node:crypto";
import type { AddressInfo } from "node:net";

export const PUBLISHABLE = "sb_publishable_TEST_PLACEHOLDER_NOT_A_REAL_KEY";

type Key = { kid: string; priv: KeyObject; pub: KeyObject };
const newKey = (): Key => { const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" }); return { kid: randomUUID(), priv: privateKey, pub: publicKey }; };
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export async function startMockSupabase() {
  let keys: Key[] = [newKey()];
  const profiles = new Map<string, string>();        // id → role (the profiles table)
  const calls = { jwks: 0, rest: [] as IncomingHttpHeaders[] };
  let restDown = false;

  const checkToken = (auth: string | undefined) => {  // what PostgREST does before RLS
    const t = auth?.replace(/^Bearer /, "") ?? "";
    const [h, p, s] = t.split(".");
    try {
      const header = JSON.parse(Buffer.from(h, "base64url").toString());
      const k = keys.find(k => k.kid === header.kid);
      if (!k || header.alg !== "ES256") return null;
      if (!verify("sha256", Buffer.from(`${h}.${p}`), { key: k.pub, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url"))) return null;
      const c = JSON.parse(Buffer.from(p, "base64url").toString());
      return c.exp > Date.now() / 1000 ? c : null;
    } catch { return null; }
  };

  const server = createServer((req, res) => {
    const url = new URL(req.url!, "http://x");
    const send = (status: number, body: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
    if (url.pathname === "/auth/v1/.well-known/jwks.json") {
      calls.jwks++;
      return send(200, { keys: keys.map(k => ({ ...k.pub.export({ format: "jwk" }), kid: k.kid, alg: "ES256", use: "sig" })) });
    }
    if (url.pathname === "/rest/v1/profiles") {
      calls.rest.push(req.headers);
      if (restDown) return send(500, { message: "down" });
      if (req.headers.apikey !== PUBLISHABLE) return send(401, { message: "Invalid API key" });
      const claims = checkToken(req.headers.authorization);
      if (!claims) return send(401, { code: "PGRST301", message: "JWT invalid" });
      const id = url.searchParams.get("id")?.replace(/^eq\./, "");
      // RLS: `using ((select auth.uid()) = id)` → only the caller's own row is visible.
      const rows = [...profiles].filter(([pid]) => pid === claims.sub && pid === id).map(([, role]) => ({ role }));
      return send(200, rows);
    }
    send(404, { message: "not found" });
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  /** Mint an access token. Overrides let tests forge bad ones. */
  function mint(over: Record<string, unknown> = {}, opt: { alg?: string; kid?: string; key?: KeyObject; iss?: string } = {}) {
    const now = Math.floor(Date.now() / 1000);
    const claims = { aal: "aal1", amr: [{ method: "password", timestamp: now - 30 }], aud: "authenticated", email: "someone@example.com",
      exp: now + 3600, iat: now - 30, is_anonymous: false, iss: opt.iss ?? `${url}/auth/v1`, role: "authenticated",
      session_id: randomUUID(), sub: randomUUID(), app_metadata: {}, user_metadata: {}, ...over };
    const header = { alg: opt.alg ?? "ES256", typ: "JWT", kid: opt.kid ?? keys[0].kid };
    const data = `${b64(header)}.${b64(claims)}`;
    const sig = opt.alg === "none" ? "" : sign("sha256", Buffer.from(data), { key: opt.key ?? keys[0].priv, dsaEncoding: "ieee-p1363" }).toString("base64url");
    return { token: `${data}.${sig || "AA"}`, claims };
  }

  return {
    url, profiles, calls, mint,
    rotateKey: () => { keys = [newKey(), ...keys]; },   // new key first, old key still published
    foreignKey: () => newKey().priv,                     // a key from "another project"
    setRestDown: (v: boolean) => { restDown = v; },
    close: () => new Promise<void>(r => server.close(() => r())),
  };
}
