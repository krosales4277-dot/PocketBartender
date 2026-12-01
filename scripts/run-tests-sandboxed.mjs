// Sandboxed test run (ADR 0002 section 8, threat model C6 / R2). `npm run build` runs agent-written tests, so the
// test step must not be able to change node_modules, the source tree or anything that is later bundled.
// Layers (docs/runbooks/build-sandbox.md):
//   1. Vitest runs under Node's permission model: read anywhere, write ONLY to one fresh temp directory.
//      The forks pool is used because Vitest overrides worker-thread execArgv, which silently drops the
//      restrictions in threads (measured: writes succeeded in threads). Forked children and any node process a
//      test starts inherit the restrictions. --allow-child-process is needed by the forks pool.
//   2. Residual gap, stated plainly: a test can still start a NON-node program (for example `sh`) and that
//      program is not bound by Node's permission model, and outbound network is not restricted either. That is
//      why detection backs up prevention: the process group is killed when the run ends, then /proc is swept for
//      any process that started after the run began (a `setsid` daemon escapes the group). Any survivor fails
//      the step. Vitest gets an allow-listed environment, so build secrets are not visible to tests.
//   3. node_modules (and knowledge/node_modules) are fingerprinted (path, type, size, mtime of every entry)
//      before and after; any difference fails the step. check-tree-clean (last build step) covers the tracked
//      tree, untracked files and unexpected ignored files. A failed build deploys nothing.
// Prints counts only, never file names from node_modules.
// Usage: node scripts/run-tests-sandboxed.mjs [--root <dir>] [vitest args...]
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

/** Fingerprint of a directory tree: one sha256 over sorted "path|type|size|mtimeMs" lines. Fast: stats only. Nothing is skipped, cache folders included. */
/** @param {string} dir @returns {{ digest: string, entries: number }} */
export function fingerprintTree(dir) {
  const hash = createHash("sha256");
  let entries = 0;
  /** @param {string} d @param {string} rel */
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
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

const IS_LINUX = process.platform === "linux";

/** Allow-listed environment for the test run. Never NODE_OPTIONS, never anything secret-looking. */
const ENV_ALLOW = ["PATH", "HOME", "LANG", "LC_ALL", "TZ", "TERM"];
/** @param {string} tmp @param {NodeJS.ProcessEnv} src */
function testEnv(tmp, src) {
  /** @type {Record<string, string>} */
  const env = {};
  for (const k of ENV_ALLOW) if (src[k] !== undefined) env[k] = src[k];
  return { ...env, PB_SANDBOX: "1", PB_TEST_TMP: tmp, TMPDIR: tmp, CI: "true", NODE_NO_WARNINGS: "1" };
}

/**
 * Parses /proc/<pid>/stat: start time in clock ticks (field 22), parent pid (field 4), state (field 3).
 * The command name (field 2) may contain spaces and parentheses, so everything is read after the LAST ")".
 * @param {number} pid
 * @returns {{ start: number, ppid: number, state: string } | null}
 */
function procStat(pid) {
  try {
    const raw = readFileSync(`/proc/${pid}/stat`, "utf8");
    const f = raw.slice(raw.lastIndexOf(")") + 2).split(" ");
    const start = Number(f[19]);
    const ppid = Number(f[1]);
    return Number.isFinite(start) && Number.isFinite(ppid) ? { start, ppid, state: f[0] ?? "" } : null;
  } catch {
    return null; // the process ended between listing and reading
  }
}

/** @param {number} pid */
export function startTicks(pid) {
  return procStat(pid)?.start ?? null;
}

/**
 * Same-user processes that started at or after `since` (clock ticks) and are not us or zombies.
 * Both modes use the same targeted rule: only orphans (parent pid 1, or a parent that no longer exists) or processes
 * that carry this run's PB_TEST_TMP marker in their environment. A blanket "every same-user process" rule was tried
 * for CI/Netlify and failed every deploy: it also caught Netlify's own build helpers. `all` now only changes the log
 * line. Known gap: where a subreaper (not pid 1) adopts orphans, an unmarked orphan of a test that cleared its
 * environment is not found. Accepted: production deploys only from Git-triggered Netlify builds, and V1 proves there
 * that orphans reparent to pid 1.
 * @param {number} since @param {string} marker @param {boolean} all
 * @returns {number[]}
 */
function stragglers(since, marker, all) {
  const uid = process.getuid?.();
  const out = [];
  for (const name of readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    const pid = Number(name);
    if (pid === process.pid) continue;
    const st = procStat(pid);
    if (!st || st.state === "Z" || st.start < since) continue;
    try {
      if (uid !== undefined && statSync(`/proc/${pid}`).uid !== uid) continue;
    } catch {
      continue;
    }
    // Both modes use the targeted rule. A blanket same-user sweep (the old `all` mode) also caught Netlify's own
    // build helpers started during the run, could not stop them and failed every Netlify deploy (2026-11-30/12-01).
    // `all` now only changes the log line; Approve stays off until V1 confirms orphans reparent to pid 1 on Netlify.
    void all;
    {
      let marked = false;
      try {
        marked = readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").includes(`PB_TEST_TMP=${marker}`);
      } catch {
        // not readable: fall through to the orphan test
      }
      const orphan = st.ppid === 1 || !procStat(st.ppid); // reparented to init (children of a killed orphan follow on the next pass)
      if (!marked && !orphan) continue;
    }
    out.push(pid);
  }
  return out;
}

/**
 * Kills every process the test run left behind and reports how many (a `setsid` daemon escapes the process-group
 * kill). Repeats until a pass finds none, at most 5 passes. Fails closed on Linux when /proc cannot be read.
 * @param {number | null} since @param {string} marker @param {boolean} all
 * @returns {Promise<string[]>} problems
 */
async function sweepStragglers(since, marker, all) {
  if (!IS_LINUX) return []; // no /proc: documented gap on macOS dev machines; Netlify builds run on Linux
  if (since === null) return ["could not read the test process start time (failing closed)"];
  let killed = 0;
  try {
    for (let pass = 0; pass < 5; pass++) {
      const pids = stragglers(since, marker, all);
      if (pids.length === 0) {
        return killed > 0 ? [`${killed} process(es) from the test run were still running (killed)`] : [];
      }
      for (const pid of pids) {
        try {
          process.kill(pid, "SIGKILL");
          killed += 1;
        } catch {
          // already gone
        }
      }
      await new Promise((res) => setTimeout(res, 100));
    }
  } catch {
    return ["could not read /proc to look for leftover processes (failing closed)"];
  }
  return [`${killed} process(es) from the test run were still running and some could not be stopped`];
}

const WATCHED = ["node_modules", "knowledge/node_modules"];
/** @param {string} root */
const fingerprintAll = (root) => WATCHED.map((d) => (existsSync(join(root, d)) ? fingerprintTree(join(root, d)) : { digest: "absent", entries: 0 }));

/**
 * Runs Vitest in the sandbox. Resolves { status, problems }.
 * @param {{ root: string, vitestArgs?: string[], vitestBin?: string, stdio?: "inherit" | "ignore", sweepAll?: boolean }} o
 * @returns {Promise<{ status: number, problems: string[] }>}
 */
export async function runSandboxed({ root, vitestArgs = [], vitestBin = join(here, "..", "node_modules", "vitest", "vitest.mjs"), stdio = "inherit", sweepAll = Boolean(process.env.CI || process.env.NETLIFY) }) {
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
    env: testEnv(tmp, process.env),
  });
  const since = child.pid ? startTicks(child.pid) : null;
  if (stdio === "inherit") console.log(`test:sandboxed: sweep: ${sweepAll ? "all" : "local"}`); // proves the mode in the Netlify deploy log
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
  problems.push(...(await sweepStragglers(since, tmp, sweepAll)));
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
