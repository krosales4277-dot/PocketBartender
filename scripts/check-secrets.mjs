// Fails (exit 1) if any built file contains a secret-looking string. Usage: node scripts/check-secrets.mjs dist
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import { findSecrets } from "./secret-patterns.mjs";

const dir = process.argv[2] ?? "dist";
if (!existsSync(dir)) { console.error(`check:secrets: ${dir}/ not found; run the build first`); process.exit(1); }

/** @param {string} d @returns {string[]} */
const walk = (d) => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });

let bad = 0, count = 0;
for (const file of walk(dir)) {
  count++;
  const found = findSecrets(readFileSync(file).toString("latin1"));
  if (found.length) { bad++; console.error(`check:secrets: ${file} contains ${found.join(", ")}`); }
}
if (bad) process.exit(1);
console.log(`check:secrets: ${count} files in ${dir}/ clean`);
