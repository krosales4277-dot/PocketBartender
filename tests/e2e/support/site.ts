// Builds the front end into a scratch folder and serves it the way Netlify does (SPA rewrites, the real CSP from
// public/_headers after scripts/write-csp.mjs). Lets a spec choose its own build-time Supabase config
// (a fake one, or none) without touching dist/.
import { execFileSync } from "node:child_process";
import { createServer, type Server } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join, normalize } from "node:path";

const root = new URL("../../../", import.meta.url).pathname;
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json",
};
const SPA = /^\/(snap|bar|settings|results|favourites|how-it-works|resources|console|drink\/.+|console\/.+|auth\/(callback|confirm|reset))$/;

export interface Site { url: string; stop: () => Promise<void> }

export const FAKE_REF = "abcdefghijklmnopqrst";
export const FAKE_SUPABASE_URL = `https://${FAKE_REF}.supabase.co`;
export const FAKE_KEY = "sb_publishable_FAKEFAKEFAKEFAKEFAKE0123456789";

export async function startSite(env: Record<string, string>): Promise<Site> {
  const dir = mkdtempSync(join(tmpdir(), "pb-e2e-"));
  const buildEnv = { ...process.env, VITE_SUPABASE_URL: "", VITE_SUPABASE_PUBLISHABLE_KEY: "", SUPABASE_URL: "", ...env };
  const opts = { cwd: root, env: buildEnv, stdio: "pipe" as const };
  execFileSync("npx", ["vite", "build", "--outDir", dir, "--emptyOutDir", "--bypass-lock", "--logLevel", "warn"], opts);
  execFileSync("node", ["scripts/write-csp.mjs", dir], opts);
  const csp = /^\s*Content-Security-Policy:\s*(.+)$/m.exec(readFileSync(join(dir, "_headers"), "utf8"))?.[1]?.trim() ?? "";

  const server: Server = createServer((req, res) => {
    const path = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    if (path === "/sw.js") { res.writeHead(200, { "content-type": TYPES[".js"] }); res.end("// no service worker in this scratch build"); return; }
    let file = join(dir, normalize(path).replace(/^(\.\.[/\\])+/, ""));
    if (!existsSync(file) || statSync(file).isDirectory()) file = SPA.test(path.replace(/\/$/, "")) || path === "/" ? join(dir, "index.html") : join(dir, "404.html");
    const found = existsSync(file) && !file.endsWith("404.html");
    res.writeHead(found ? 200 : 404, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "content-security-policy": csp });
    res.end(existsSync(file) ? readFileSync(file) : "Not found");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () => new Promise((ok) => { server.close(() => { rmSync(dir, { recursive: true, force: true }); ok(); }); }),
  };
}
