// Serves dist/ like Netlify does, for local checks and Playwright: applies public/_headers rules
// (all matching rules merge), _redirects rewrites (status 200), and 404.html for anything else.
// Usage: node scripts/serve-dist.mjs [port]   (default 4173, binds 127.0.0.1)
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const port = Number(process.argv[2] ?? process.env.PORT ?? 4173);

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".png": "image/png", ".svg": "image/svg+xml", ".json": "application/json", ".webmanifest": "application/manifest+json",
  ".ico": "image/x-icon", ".txt": "text/plain; charset=utf-8",
};

/** @returns {{ pattern: string, headers: [string, string][] }[]} */
function parseHeaders() {
  const file = join(dist, "_headers");
  if (!existsSync(file)) return [];
  /** @type {{ pattern: string, headers: [string, string][] }[]} */
  const rules = [];
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { rules.push({ pattern: line.trim(), headers: [] }); continue; }
    const i = line.indexOf(":");
    rules.at(-1)?.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return rules;
}

/** @returns {Map<string, string>} from → to (status 200 rewrites only) */
function parseRedirects() {
  const file = join(dist, "_redirects");
  const map = new Map();
  if (!existsSync(file)) return map;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    const parts = line.trim().split(/\s+/);
    if (!parts[0] || parts[0].startsWith("#")) continue;
    if (parts[2] === "200" && parts[1]) map.set(parts[0], parts[1]);
  }
  return map;
}

/** @param {string} pattern @param {string} path */
const matches = (pattern, path) =>
  new RegExp("^" + pattern.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$").test(path);

const headerRules = parseHeaders();
const rewrites = parseRedirects();

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const requested = decodeURIComponent(url.pathname);
  let status = 200;
  /** @param {string} p */
  const fileFor = (p) => {
    const f = normalize(join(dist, p.endsWith("/") ? p + "index.html" : p));
    return f.startsWith(dist) && existsSync(f) && statSync(f).isFile() ? f : null;
  };
  let file = fileFor(requested);
  if (!file) {
    const to = rewrites.get(requested.replace(/\/$/, "") || "/");
    if (to) file = fileFor(to);
  }
  if (!file) { status = 404; file = fileFor("/404.html"); }
  for (const rule of headerRules) if (matches(rule.pattern, requested)) for (const [k, v] of rule.headers) res.setHeader(k, v);
  if (!res.hasHeader("Content-Type")) res.setHeader("Content-Type", TYPES[/** @type {keyof typeof TYPES} */ (extname(file ?? ""))] ?? "application/octet-stream");
  res.writeHead(status);
  res.end(file ? readFileSync(file) : "Not found");
}).listen(port, "127.0.0.1", () => console.log(`serving dist/ on http://127.0.0.1:${port}`));
