# Runbook: the sandboxed test run

> Owner: `netlify-engineer` (Ruben). Needed for: switching on Approve in production (threat model C6 / R2, ADR 0002 section 8, Vera's C-1a). The ADR text is for `software-architect` to write; this note is the measured design.

## Why

`npm run build` runs Vitest, and agents may propose tests (`tests/`). A test is code that runs at build time with the build's file access. It must not be able to change `node_modules`, the source tree or anything that is bundled afterwards.

## Design (three layers)

| Layer | What | Where |
|---|---|---|
| 1. Permission model | Vitest runs as `node --permission --allow-fs-read=* --allow-fs-write=<one fresh temp dir> --allow-child-process --allow-addons ... vitest run --pool=forks --configLoader=native`. Writes anywhere else (`node_modules`, `src`, `netlify`, `netlify.toml`, the repo root) throw `ERR_ACCESS_DENIED`. Node processes a test starts inherit the same limits. | `scripts/run-tests-sandboxed.mjs` (`npm test`) |
| 2. Integrity check | Before and after the run, `node_modules` and `knowledge/node_modules` are fingerprinted (every path, type, size and mtime, about 1 s). Any difference fails the step. Nothing is skipped, cache folders included. The runner then kills the test process group, and sweeps `/proc` for any same-user process that started after the run began (a `setsid` daemon escapes the group), killing and counting them until none remain (max 5 passes). A survivor fails the step with "N process(es) from the test run were still running (killed)"; on Linux an unreadable `/proc` fails closed. Both CI/Netlify and a developer machine use the same targeted rule: only **orphans** (parent pid 1, or a parent that no longer exists) and processes carrying the run's `PB_TEST_TMP` marker are killed. A blanket "every same-user process" sweep was tried for Netlify and failed every deploy, because it also caught Netlify's own build helpers ("40 process(es) ... could not be stopped"). The runner still prints `test:sandboxed: sweep: all` (CI/Netlify) or `sweep: local` in the log; the word only labels where it ran. Vitest gets an allow-listed environment (`PATH`, `HOME`, `LANG`, `LC_ALL`, `TZ`, `TERM` plus the `PB_*`, `TMPDIR`, `CI`, `NODE_NO_WARNINGS` it needs), never `NODE_OPTIONS` or build variables. | same script |
| 3. Tree guard, last | `scripts/check-tree-clean.mjs` stays the last build step: fails on any changed or untracked file, any **unexpected ignored file** (for example a planted `.env`; `node_modules`, `dist`, `coverage`, `test-results`, `.netlify`, `*.log`, `*.tsbuildinfo` are allowed), and on forbidden Netlify output folders. | `npm run build` |

A failed build deploys nothing, so detection (layers 2 and 3) is enough to protect production even where prevention (layer 1) has a gap.

## Measured on Node 22.23 and Vitest 5.1.2 (what was tried)

| Try | Result |
|---|---|
| `--pool=threads` with `--allow-worker` | Starts, but **the restrictions are lost in the test workers** (Vitest sets its own `execArgv` for workers): writes into `src` and `netlify.toml` succeeded. Rejected. |
| Default config loader | Vite writes a bundle into `node_modules/.vite-temp`, denied. Fixed with `--configLoader=native`; the Vite cache goes to the temp dir (`PB_TEST_TMP` in `vitest.config.ts`). |
| Native binding | Vitest 5's bundler needs `--allow-addons`. |
| `--pool=forks` with `--allow-child-process` | Works. The forked children inherit the restrictions: verified by `tests/guards/sandbox-canary.test.ts`. About 5 s for the whole suite. |
| Throwaway copy of the tree | Not chosen: `node_modules` is 30,000 files and a symlink to it is writable; Node's permission model gives the same protection at no copy cost. |

## Known gaps (accepted, stated plainly)

- **A test can start a non-Node program** (for example `sh -c 'echo x > ...'`). Node's permission model does not bind it. Layers 2 and 3 catch writes into `node_modules`, tracked files, untracked files and unexpected ignored files; `tests/guards/sandbox-runner.meta.ts` proves it for `node_modules`. Writes outside the repo (home folder, global tools) are not detected. Vera's test flags (`child_process`, `require`, computed `import()`) remain the first tripwire.
- **Outbound network is not restricted** by Node 22's permission model. Keep secrets out of the Builds scope (already the rule).
- A background process that outlives the test run is killed by the group kill or the `/proc` sweep, and the step fails. Not handled: Linux-less machines (the sweep is skipped), a process that changes user, one respawned faster than 5 sweep passes (the step still fails).
- **Subreapers:** the sweep finds orphans by parent pid 1 (or a vanished parent) and by the `PB_TEST_TMP` marker, on every machine. Where a subreaper other than pid 1 adopts orphans (for example `systemd --user` on a laptop) and the test cleared its environment (`env -i`), a leftover process can be missed. Accepted for laptops: **production deploys only from Git-triggered Netlify builds**, **never `netlify deploy --prod` from a laptop**. For Netlify the V1 check below proves that orphans there reparent to pid 1 (`ORPHAN_PPID=1`); if it prints anything else, Approve stays off.
- Another Vite/Vitest process writing into `node_modules` while the test step runs is reported as tampering (no cache folder is skipped).

## Guard tests

| Test | Runs in | Proves |
|---|---|---|
| `tests/guards/sandbox-canary.test.ts` | `npm test` (inside the sandbox) | Writes to `node_modules`, `src`, `netlify/functions`, `public`, `tests`, `scripts`, `docs`, the repo root and existing files (`netlify.toml`, `package.json`) are denied; only the temp dir is writable; a node child process is restricted too. Fails if `PB_SANDBOX` is unset (bare `vitest` / `npm run test:raw`). |
| `tests/guards/sandbox-runner.meta.ts` | `npm run test:guards` (plain Vitest, part of `npm run check`) | Builds a throwaway project and runs hostile tests through the real runner: a write into `node_modules` or `src` fails the build and leaves no file; a swallowed error still leaves no file; a shell escape into `node_modules` is caught by the fingerprint; a delayed `setsid` writer (with and without an empty environment, in both sweep modes) is killed, fails the build and never writes; a fake build secret and `NODE_OPTIONS` do not reach the tests; the fingerprint reacts to add, resize, touch and remove, including under `.vite-temp`. |
| `tests/unit/tree-clean.test.ts` | `npm test` | Layer 3, including unexpected ignored files. |

`tests/guards/` is denied to the Agent Console (Vera's allow-list), so agents cannot edit these tests.

## Operate

- Run the suite as the build does: `npm test`. Expect `test:sandboxed: tests passed, node_modules unchanged`.
- Plain `npm run test:raw` is for quick local runs only; the canary is expected to fail there.
- If a legitimate new test needs a temp file, it writes under `os.tmpdir()` (the runner points `TMPDIR` at the allowed folder).
- If Node changes the permission flags (the warnings say the model is still under development), re-run the canary; a red canary means the sandbox no longer holds, and Approve stays off (`CONSOLE_APPROVE_ENABLED` unset).
- Undo: set `"test": "vitest run"` again in `package.json`. Do not do this while Approve is on.

## One-off check on a Deploy Preview (V1, for the lead)

Goal: prove that the build's tests cannot see secrets and that the checkout holds no stored Git credential. You do it once, in the Netlify website. It prints **names and counts only, never values**. The file goes in `tests/guards/`, which the Agent Console cannot touch.

1. Make a throwaway branch of the repo (GitHub, branch menu, type `tmp/v1-check`, Create branch).
2. On that branch, add the file `tests/guards/zz-v1-check.test.ts` (GitHub, Add file, Create new file) with exactly this content, then commit it to the branch:

   ```ts
   import { it } from "vitest";
   import { execFileSync } from "node:child_process";
   import { existsSync, readFileSync } from "node:fs";
   import { homedir } from "node:os";
   const CRED = /(extraheader|insteadOf|password|token|x-access-token|https:\/\/[^/\s]*@)/gi;
   const count = (p: string) => (existsSync(p) ? (readFileSync(p, "utf8").match(CRED) ?? []).length : -1);
   it("V1 (names and counts only)", () => {
     console.log("TEST_ENV_NAMES", Object.keys(process.env).sort().join(","));
     for (const p of [`${process.cwd()}/.git/config`, `${homedir()}/.gitconfig`, `${homedir()}/.git-credentials`, `${homedir()}/.config/git/credentials`, `${homedir()}/.netrc`])
       console.log("CRED_LINES", p.replace(homedir(), "~"), count(p));
     let pid = process.ppid; const names = new Set<string>();
     for (let i = 0; i < 12 && pid > 1; i++) {
       try { for (const kv of readFileSync(`/proc/${pid}/environ`, "utf8").split("\0")) if (kv) names.add(kv.slice(0, kv.indexOf("="))); } catch {}
       const st = readFileSync(`/proc/${pid}/stat`, "utf8"); pid = Number(st.slice(st.lastIndexOf(")") + 2).split(" ")[1]);
     }
     console.log("ANCESTOR_ENV_NAMES", [...names].sort().join(","));
     // Orphan check: a detached process whose parent has exited must be adopted by pid 1 on Netlify.
     const orphan = Number(execFileSync("/bin/sh", ["-c", "setsid sleep 30 >/dev/null 2>&1 & echo $!"], { encoding: "utf8" }).trim());
     execFileSync("/bin/sleep", ["0.5"]);
     const ost = readFileSync(`/proc/${orphan}/stat`, "utf8");
     console.log("ORPHAN_PPID=" + Number(ost.slice(ost.lastIndexOf(")") + 2).split(" ")[1]));
     process.kill(orphan, "SIGKILL");
   });
   ```

3. Get a Deploy Preview of that branch: open a **draft pull request** from `tmp/v1-check` into `main` (or, in Netlify, Site configuration, Build and deploy, Branches and deploy contexts, turn on branch deploys for `tmp/v1-check`). Netlify, Deploys, open the new preview's deploy log.
4. In the log, search for `sweep:`, `TEST_ENV_NAMES`, `CRED_LINES` and `ANCESTOR_ENV_NAMES`. The check passes only if all of these are true:
   - the sweep line says `sweep: all` (only a label for where it ran);
   - the line `ORPHAN_PPID=1` is printed (an orphan is adopted by pid 1 on Netlify; any other number means the sweep would miss orphans there, so Approve stays off);
   - every `CRED_LINES` number is `0` or `-1` (`-1` means the file does not exist);
   - `ANCESTOR_ENV_NAMES` contains `NETLIFY`;
   - no name in `ANCESTOR_ENV_NAMES` matches `TOKEN`, `SECRET`, `PASSWORD`, `AUTH`, `CREDENTIAL`, `BLOBS_CONTEXT` or `KEY`, except `SUPABASE_PUBLISHABLE_KEY` and `VITE_SUPABASE_PUBLISHABLE_KEY`;
   - `TEST_ENV_NAMES` holds only `CI, HOME, LANG, LC_ALL, NODE_NO_WARNINGS, PATH, PB_SANDBOX, PB_TEST_TMP, TERM, TMPDIR, TZ` plus names Vitest adds itself (`BASE_URL, DEV, FORCE_TTY, MODE, NODE_ENV, NODE_OPTIONS, PROD, SSR, TEST, VITEST, VITEST_MODE, VITEST_POOL_ID, VITEST_WORKER_ID`).
   If any line fails, do not switch Approve on; send the log lines (names and counts only) to Ruben.
5. Clean up: close the draft pull request without merging, delete the branch `tmp/v1-check` (GitHub, Branches, trash icon), and in Netlify delete that deploy under Deploys if you want. Nothing from this check goes to `main`. The test file is not a permanent guard; it is deleted with the branch.
