// Example 2: parse _headers the way Netlify documents it (path line + indented headers, # comments)
// and assert our security baseline. Run: node check-headers.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

export function parseHeaders(text: string): Map<string, Map<string, string>> {
  const rules = new Map<string, Map<string, string>>(); let current: Map<string, string> | null = null;
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { current = new Map(); rules.set(line.trim(), current); continue; }
    const i = line.indexOf(":"); assert.ok(current && i > 0, `header line outside a path: ${line}`);
    current!.set(line.slice(0, i).trim().toLowerCase(), line.slice(i + 1).trim());   // names are case-insensitive
  }
  return rules;
}

const rules = parseHeaders(readFileSync(new URL("./_headers", import.meta.url), "utf8"));
const all = rules.get("/*")!;
const csp = Object.fromEntries(all.get("content-security-policy")!.split(";").map(d => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));
// D7: our /api plus exactly one Supabase project origin (placeholder here), never a wildcard.
assert.equal(csp["connect-src"][0], "'self'", "browser talks to our own /api");
assert.equal(csp["connect-src"].length, 2, "plus exactly one other origin: our Supabase project");
assert.match(csp["connect-src"][1], /^https:\/\/[a-zA-Z0-9-]+\.supabase\.co$/, "exact Supabase project origin");
assert.ok(!csp["connect-src"].some((s: string) => s.includes("*")), "no wildcard origins");
assert.deepEqual(csp["frame-ancestors"], ["'none'"]);
assert.ok(csp["img-src"].includes("https://www.thecocktaildb.com"));
assert.ok(!csp["script-src"].includes("'unsafe-inline'"), "no inline scripts");
assert.equal(all.get("x-content-type-options"), "nosniff");
assert.equal(rules.get("/manifest.webmanifest")!.get("content-type"), "application/manifest+json");
assert.equal(rules.get("/sw.js")!.get("cache-control"), "no-cache");
const IGNORED = ["set-cookie", "location", "content-length", "date", "server"];
for (const [path, h] of rules) for (const name of h.keys()) assert.ok(!IGNORED.includes(name), `${name} on ${path} would be ignored by Netlify`);
const toml = readFileSync(new URL("./netlify.toml", import.meta.url), "utf8");
assert.match(toml, /publish = "dist"/); assert.match(toml, /included_files = \[".claude\/agents\/\*\.md"\]/);
assert.doesNotMatch(toml, /rateLimit|rate_limit/, "function rate limits can't live in netlify.toml");
console.log(`PASS 02-site-config: ${rules.size} header rules valid; CSP baseline holds`);
