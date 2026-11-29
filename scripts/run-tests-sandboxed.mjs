// Sandboxed test run (ADR 0002 section 8, threat model C6 / R2). `npm run build` runs agent-written tests, so the
// test step must not be able to change node_modules, the source tree or anything that is later bundled.
// Layers (docs/runbooks/build-sandbox.md):
//   1. Vitest runs under Node's permission model: read anywhere, write ONLY to one fresh temp directory.
//      The forks pool is used because Vitest overrides worker-thread execArgv, which silently drops the
//      restrictions in threads (measured: writes succeeded in threads). Forked children and any node process a
//      test starts inherit the restrictions. --allow-child-process is needed by the forks pool.
//   2. Residual gap, stated plainly: a test can still start a NON-node program (for example `sh`) and that
//      program is not bound by Node's permission model, and outbound network is not restricted either. That is
//      why layer 3 detects instead of trusting layer 1: the whole process group is killed when the run ends.
//   3. node_modules (and knowledge/node_modules) are fingerprinted (path, type, size, mtime of every entry)
//      before and after; any difference fails the step. check-tree-clean (last build step) covers the tracked
//      tree, untracked files and unexpected ignored files. A failed build deploys nothing.
// Prints counts only, never file names from node_modules.
// Usage: node scripts/run-tests-sandboxed.mjs [--root <dir>] [vitest args...]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Fingerprint of a directory tree: one sha256 over sorted "path|type|size|mtimeMs" lines. Fast: stats only. */
// Top-level cache folders that Vite/Vitest rewrite on every run (and that no build step executes) are skipped,
// otherwise a second Vitest run on the same machine would look like tampering.
const CACHE_DIRS = new Set([".vite", ".vite-temp", ".vitest-cache"]);

/** @param {string} dir @returns {{ digest: string, entries: number }} */
export function fingerprintTree(dir) {
  const hash = createHash("sha256");
  let entries = 0;
  /** @param {string} d @param {string} rel */
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true }).filter((x) => rel !== "" || !CACHE_DIRS.has(x.name)).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const p = join(d, e.name);
      const r = `${rel}/${e.name}`;
      const s = lstatSync(p);
      entries += 1;
      hash.update(`${r}|${e.isDirectory() ? "d" : e.isSymbolicLink() ? "l" : "f"}|${e.isDirectory() ? 0 : s.size}|${e.isDirectory() ? 0 : Math.round(s.mtimeMs)}\n`);
      if (e.isDirectory()) walk(p, r);
    }
  };
  walk(dir, "");
  return { digest: hash.digest("hex"), entries };
}

const WATCHED = ["node_modules", "knowledge/node_modules"];
/** @param {string} root */
const fingerprintAll = (root) => WATCHED.map((d) => (existsSync(join(root, d)) ? fingerprintTree(join(root, d)) : { digest: "absent", entries: 0 }));

/**
 * Runs Vitest in the sandbox. Resolves { status, problems }.
 * @param {{ root: string, vitestArgs?: string[], vitestBin?: string, stdio?: "inherit" | "ignore" }} o
 * @returns {Promise<{ status: number, problems: string[] }>}
 */
export async function runSandboxed({ root, vitestArgs = [], vitestBin = join(here, "..", "node_modules", "vitest", "vitest.mjs"), stdio = "inherit" }) {
  /** @type {string[]} */
  const problems = [];
  const before = fingerprintAll(root);
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), "pb-test-")));
  const args = [
    "--permission",
    "--allow-fs-read=*",
    `--allow-fs-write=${tmp}`,
    "--allow-child-process", // the forks pool starts one child per test file; children inherit the restrictions
    "--allow-addons", // Vitest 5's bundler (native binding) loads as an addon; it cannot start without it
    "--no-warnings",
    vitestBin,
    "run",
    "--pool=forks",
    "--configLoader=native", // the default loader writes a temp bundle into node_modules/.vite-temp
    ...vitestArgs,
  ];
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio,
    detached: true, // own process group, so leftovers can be killed
    env: { ...process.env, PB_SANDBOX: "1", PB_TEST_TMP: tmp, TMPDIR: tmp, CI: "true", NODE_NO_WARNINGS: "1" },
  });
  /** @type {number | string} */
  const code = await new Promise((res) => {
    child.on("error", () => res(-1));
    child.on("exit", (c, sig) => res(c ?? sig ?? -1));
  });
  try {
    if (child.pid) process.kill(-child.pid, "SIGKILL"); // anything a test left running in the group
  } catch {
    // group already gone: the normal case
  }
  rmSync(tmp, { recursive: true, force: true });
  const after = fingerprintAll(root);
  before.forEach((b, i) => {
    if (after[i]?.digest !== b.digest) problems.push(`${WATCHED[i]} changed during the tests (${b.entries} -> ${after[i]?.entries} entries)`);
  });
  if (code !== 0) problems.push(`tests failed (exit ${code})`);
  return { status: problems.length === 0 ? 0 : 1, problems };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  let root = resolve(here, "..");
  const i = argv.indexOf("--root");
  if (i >= 0) {
    root = resolve(argv[i + 1] ?? ".");
    argv.splice(i, 2);
  }
  const { status, problems } = await runSandboxed({ root, vitestArgs: argv });
  for (const p of problems) console.error(`test:sandboxed: ${p}`);
  if (status === 0) console.log("test:sandboxed: tests passed, node_modules unchanged");
  process.exit(status);
}
