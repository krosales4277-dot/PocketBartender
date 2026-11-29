// Last build step (Vera R1, D8): fails when the build changed or added any file outside the ignored outputs.
// Why: agent-written tests run inside the build, so a test could write into the tree (for example a Netlify
// function bundle or an edge function) that would then ship. It also fails when HEAD is not the commit Netlify
// says it is building ($COMMIT_REF), and when any Netlify function/edge-function output folder exists.
// Fails closed: if git itself errors, the build fails. Prints only counts, never file names or contents.
// Usage: node scripts/check-tree-clean.mjs [repoDir]   (default: the current directory)
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Ignored paths a normal build may leave behind. Any other ignored file (for example a planted .env or a stray
// script hidden by .gitignore) fails the build: git status alone would not show it.
const ALLOWED_IGNORED = /(^|\/)(node_modules|dist|test-results|playwright-report|\.netlify|coverage)\/|\.tsbuildinfo$|\.log$/;

const FORBIDDEN_DIRS = [".netlify/functions-internal", ".netlify/edge-functions", "netlify/edge-functions"];

/** @param {string} dir @param {Record<string, string | undefined>} env @returns {{ ok: boolean, problems: string[] }} */
export function checkTree(dir, env) {
  /** @type {string[]} */
  const problems = [];
  /** @param {string[]} args */
  const git = (args) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    const ref = env.COMMIT_REF?.trim().toLowerCase();
    if (ref) {
      const head = git(["rev-parse", "HEAD"]).trim().toLowerCase();
      if (head !== ref) problems.push("HEAD is not COMMIT_REF");
    }
    const changed = git(["status", "--porcelain=v1", "--untracked-files=all"]).split("\n").filter(Boolean).length;
    if (changed > 0) problems.push(`${changed} changed or untracked file(s)`);
    const ignored = git(["status", "--porcelain=v1", "--ignored=matching", "--untracked-files=all"])
      .split("\n")
      .filter((l) => l.startsWith("!! ") && !ALLOWED_IGNORED.test(l.slice(3))).length;
    if (ignored > 0) problems.push(`${ignored} unexpected ignored file(s)`);
  } catch {
    problems.push("git failed (failing closed)");
  }
  for (const d of FORBIDDEN_DIRS) if (existsSync(join(dir, d))) problems.push(`${d}/ exists`);
  return { ok: problems.length === 0, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = resolve(process.argv[2] ?? ".");
  const { ok, problems } = checkTree(dir, process.env);
  if (!ok) {
    for (const p of problems) console.error(`check:tree-clean: ${p}`);
    process.exit(1);
  }
  console.log("check:tree-clean: working tree clean");
}
