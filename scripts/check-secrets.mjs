// Fails (exit 1) if the built site or the files functions read at run time contain a secret.
// Scan 1: every file in dist/ for broad substrings, plus JWT-shaped strings whose role is service_role.
// Scan 2: full-token regexes over .claude/agents, .claude/skills, knowledge/*/docs, knowledge/*/examples and
// netlify/functions (these ship with the functions and are read by agents, so a pasted token would leak).
// Usage: node scripts/check-secrets.mjs [dist] [repoRoot]   Prints file names and labels, never the matched text.
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { findSecrets, findServiceJwts, findTokens } from "./secret-patterns.mjs";

const dir = process.argv[2] ?? "dist";
const root = resolve(process.argv[3] ?? ".");
if (!existsSync(dir)) { console.error(`check:secrets: ${dir}/ not found; run the build first`); process.exit(1); }

/** @param {string} d @returns {string[]} */
const walk = (d) => !existsSync(d) ? [] : readdirSync(d).flatMap((n) => {
  if (n === "node_modules") return [];
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

let bad = 0, count = 0;
for (const file of walk(dir)) {
  count++;
  const text = readFileSync(file).toString("latin1");
  const found = [...findSecrets(text), ...findServiceJwts(text)];
  if (found.length) { bad++; console.error(`check:secrets: ${file} contains ${found.join(", ")}`); }
}

const scanDirs = [".claude/agents", ".claude/skills", "netlify/functions"];
const knowledge = join(root, "knowledge");
if (existsSync(knowledge)) {
  for (const a of readdirSync(knowledge)) for (const sub of ["docs", "examples"]) scanDirs.push(join("knowledge", a, sub));
}
let repoCount = 0;
for (const d of scanDirs) {
  for (const file of walk(join(root, d))) {
    repoCount++;
    const found = findTokens(readFileSync(file).toString("latin1"));
    if (found.length) { bad++; console.error(`check:secrets: ${file} contains ${found.join(", ")}`); }
  }
}
if (bad) process.exit(1);
console.log(`check:secrets: ${count} files in ${dir}/ and ${repoCount} agent/knowledge/function files clean`);
