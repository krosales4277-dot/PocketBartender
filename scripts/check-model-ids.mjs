// ADR 0002 section 7, check 4: Claude model IDs appear in exactly one file (netlify/functions/_shared/models.ts).
// Scans src/, netlify/, public/ and dist/ for `claude-<word>-<digit>` anywhere else. Usage: node scripts/check-model-ids.mjs [root]
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ALLOWED = "netlify/functions/_shared/models.ts";
const DIRS = ["src", "netlify", "public", "dist"];
const MODEL_ID = /claude-[a-z]+-\d/;

/** @param {string} d @returns {string[]} */
const walk = (d) => readdirSync(d).flatMap((n) => {
  if (n === "node_modules") return [];
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});

/** @param {string} root @returns {{ files: number, hits: string[] }} */
export function findModelIds(root) {
  let files = 0;
  /** @type {string[]} */
  const hits = [];
  for (const d of DIRS) {
    if (!existsSync(join(root, d))) continue;
    for (const f of walk(join(root, d))) {
      const rel = relative(root, f).split(sep).join("/");
      if (rel === ALLOWED) continue;
      files++;
      if (MODEL_ID.test(readFileSync(f).toString("latin1"))) hits.push(rel);
    }
  }
  return { files, hits };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { files, hits } = findModelIds(resolve(process.argv[2] ?? "."));
  if (hits.length) {
    for (const h of hits) console.error(`check:model-ids: ${h} contains a Claude model ID; only ${ALLOWED} may`);
    process.exit(1);
  }
  console.log(`check:model-ids: ${files} files clean`);
}
