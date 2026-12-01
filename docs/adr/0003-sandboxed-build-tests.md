# ADR 0003: Agent-written tests run in a sandbox during the build

## Status
Accepted — security-expert pass 2026-12-01, conditional on V1 (no secrets in the build environment; see gap 6). Proposed 2026-11-29 by `software-architect` (Ines), from the design that `netlify-engineer` (Ruben) built and measured. It closes ADR 0002 §8 and the "before Approve" item of threat model C6 / R2.

**Rule:** `CONSOLE_APPROVE_ENABLED` may be set to `"true"` in production only after Vera has signed off this ADR (done 2026-12-01) **and** V1 holds. Until then it stays unset (Approve answers "switched off"; review and Reject still work).

## Context
Approve commits an agent's proposal straight to `main` (D4), and that push builds and deploys production. Agents may propose tests under `tests/` (except `tests/guards/` and `tests/security/`, which are human-only). `npm run build` runs Vitest, so an agent-written test is code that runs inside the build with the build's file access. If it could change `node_modules`, `netlify/functions/`, `netlify.toml` or anything bundled afterwards, a reviewed-looking diff could ship code nobody reviewed.

The content flags on test files (`child_process`, fs writes, `require`, computed `import()` and so on, threat model §6) are tripwires, not a sandbox: a determined model can write past a regex (R2). The tree-clean step (ADR 0002 §7.6) catches changed tracked files but not every kind of tampering. ADR 0002 §8 therefore asked for a sandboxed test run before Approve goes live, trying Node's permission model first and a throwaway copy of the tree second.

Forces:

* **D1, D3:** no servers of our own and the Netlify Free plan. The sandbox has to work inside Netlify's build container with what Node gives us: no containers, no extra services.
* The build must stay fast and simple. A failed build deploys nothing, so *detecting* tampering before deploy is as good as *preventing* it.
* Measured versions: Node 22.23 and Vitest 5.1.2. Node prints that the permission model is still under development, so the design must notice if it stops working.

## Decision
We will run the test step in three layers. Prevention comes first; two detection layers back it up, because a failed build is a safe build. The code is `scripts/run-tests-sandboxed.mjs` (what `npm test` runs) and `scripts/check-tree-clean.mjs` (the last step of `npm run build`). The operating notes are in [`../runbooks/build-sandbox.md`](../runbooks/build-sandbox.md).

| # | Layer | What it does | Catches |
|---|---|---|---|
| 1 | **Node permission model** | Vitest starts as `node --permission --allow-fs-read=* --allow-fs-write=<fresh temp dir> --allow-child-process --allow-addons … vitest run --pool=forks --configLoader=native`. The temp dir is created per run and deleted after it. `TMPDIR` and `PB_TEST_TMP` point at it, and `vitest.config.ts` puts the Vite cache there. | Any write by test code, or by a Node process a test starts, outside the temp dir (`ERR_ACCESS_DENIED`). Forked test workers inherit the flags. |
| 2 | **`node_modules` fingerprint, before and after** | One sha256 over every entry's path, type, size and mtime in `node_modules` and `knowledge/node_modules` (about 1 s). Any difference fails the step. Nothing is skipped, cache folders included. | Changes to installed packages, including those made by a non-Node program that layer 1 does not bind. |
| 3 | **Process-group kill, then a `/proc` sweep** | The runner starts Vitest in its own process group and sends `SIGKILL` to the group when the run ends. It then records nothing by name but compares start times: any same-user process that started at or after the run began (field 22 of `/proc/<pid>/stat`) is killed, repeating until a pass finds none (at most 5). The rule is targeted on every machine: only orphans (parent pid 1, or a vanished parent) and processes carrying this run's `PB_TEST_TMP` marker, so unrelated programs and Netlify's own build helpers are left alone. (A blanket "every same-user process" rule was tried for Netlify and failed every deploy.) Any survivor fails the step ("N process(es) from the test run were still running (killed)"). On Linux it fails closed if `/proc` cannot be read. | A background process, including a `setsid` daemon that leaves the process group, that a test leaves behind to write after the fingerprint. |
| 4 | **Tree clean, last build step** | Fails on any changed tracked file, any untracked file, any **unexpected ignored file** (for example a planted `.env`; only `node_modules/`, `dist/`, `coverage/`, `test-results/`, `playwright-report/`, `.netlify/`, `*.log`, `*.tsbuildinfo` are allowed), Netlify function or edge-function output folders, and `HEAD` ≠ `COMMIT_REF`. Fails closed if git errors. | Writes into the source tree by any means, including files hidden by `.gitignore`. |

(Layers 2 and 3 live in the same script; the runbook counts them as one "integrity" layer.)

Guard tests prove the layers and are human-only (`tests/guards/` is write-denied to the console):

* `tests/guards/sandbox-canary.test.ts` runs inside `npm test`. It checks that writes to `node_modules`, `src`, `netlify/functions`, `public`, `tests`, `scripts`, `docs` and the repo root, and opening `netlify.toml` or `package.json` for writing, are all denied. It also checks that the temp dir is writable and that a Node child process is restricted too. It fails if `PB_SANDBOX` is unset, so the build can't quietly run tests outside the sandbox.
* `tests/guards/sandbox-runner.meta.ts` runs in `npm run test:guards`. It runs hostile tests through the real runner on a throwaway project: a write into `node_modules` or `src`, a swallowed error, and a shell escape into `node_modules` all fail the build or leave no file. Two more cases cover the leftover-process and environment layers. First, a daemon started with `setsid`, and one started with `env -i setsid` (empty environment, so it carries no `PB_TEST_TMP` marker), both fail the step with "still running" and are killed before they can write. Second, an env-leak test checks that a fake build variable and the runner's `NODE_OPTIONS` never reach the tests.
* `tests/guards/function-imports.test.ts` runs in `npm test`. It walks the import graph from `netlify/functions/` and fails if any file a function can load is agent-writable (B4, B4-bis, B4-ter).

### B4-bis: function imports can't be shadowed
Functions hold the secrets, so every file they import must be human-only. A relative import without an extension, or with `.js`, can resolve to several candidate files (`x.ts`, `x.mts`, `x.tsx`, `x/index.ts`, …). An agent could add a file under one of those names in an agent-writable folder that the bundler picks before the reviewed one: a *shadow extension*. We will therefore:

1. Use explicit `.ts` (or `.mts`) paths for the scoring and data imports, and prefer them elsewhere. This is a habit, not the control.
2. **The control:** have the guard check **every** candidate path a specifier could resolve to, not only the one that exists today. It fails if any candidate is agent-writable under the console's `checkPath`. This is why extensionless imports are safe: 53 of the 56 function imports are extensionless today. (Decided by the lead's main session.)
3. **B4-ter, config files:** a `tsconfig.json`, `jsconfig.json` or `package.json` in a parent folder can change how an import resolves (paths, `baseUrl`, `exports`). So `tsconfig*.json` and `jsconfig*.json` are write-denied to the console at any depth. For every bundled file, `tests/guards/function-imports.test.ts` also walks each ancestor folder and requires any `tsconfig.json`, `jsconfig.json` or `package.json` it finds to be write-denied and to sit only at the repo root.

### Alternatives tried
| Option | Result | Why not |
|---|---|---|
| `--pool=threads` with `--allow-worker` | Starts, but writes into `src` and `netlify.toml` **succeeded**: Vitest sets its own `execArgv` for worker threads, so the restrictions are lost. | Looks safe, isn't. Rejected. |
| Default Vite config loader | Vite bundles the config into `node_modules/.vite-temp`, which layer 1 denies, so Vitest can't start. | Replaced by `--configLoader=native`. |
| Tighter read and child-process limits (ADR 0002 §8 as first sketched) | The forks pool needs `--allow-child-process` and Vitest 5's native bundler needs `--allow-addons`. Reads are left open (`*`). | Prevention here is about writes. Reads matter only if a secret is readable, and secrets are kept off the Builds scope. |
| Throwaway copy of the tree | Not built. `node_modules` is about 30,000 files, and a symlink to it would still be writable. | The permission model gives the same protection without the copy cost. |

### Accepted gaps (stated plainly)
These are known and accepted for v1. Detection still catches most of what they allow, and the lead's diff review stays the final control.

1. **Non-Node child processes.** A test can start `sh` or another program, and Node's permission model does not bind it. Layers 2 and 4 catch what it writes into `node_modules`, tracked files, untracked files and unexpected ignored files. The content flags on `child_process` and process spawns are the first tripwire.
2. **Outbound network is not restricted.** Node 22's permission model has no network control. That's why secrets must never have the Builds scope (threat model §9). It also means a test can call out during the build.
3. **Writes outside the repo** (home folder, global npm cache, tool folders) by a non-Node process are not detected.
4. **`/proc` sweep limits.** It needs Linux (Netlify builds run on Linux; on macOS the sweep is skipped). A process that is killed and respawned faster than the sweep, or that changes user, is not handled; after 5 passes the step fails anyway. On a developer machine an unrelated process that is neither an orphan nor marked is left running by design. That includes a `setsid` daemon that a subreaper (for example `systemd --user` on a laptop) adopts instead of PID 1 and that has an empty environment (`env -i`): the sweep misses it. The lead accepted this because only Git-triggered Netlify builds deploy, and the one-off V1 check (`ORPHAN_PPID=1`, see the runbook) proves that orphans reparent to pid 1 there. Production is never deployed with `netlify deploy --prod` from a laptop.
5. **No cache folder is skipped any more** (B2). The cost is that another Vite or Vitest run on the same machine during the test step looks like tampering. The build runs one step at a time, so this affects only people who run two Vitest processes at once locally.
6. **The test environment is an allow-list** (B3): `PATH`, `HOME`, `LANG`, `LC_ALL`, `TZ`, `TERM`, plus `PB_SANDBOX`, `PB_TEST_TMP`, `TMPDIR`, `CI`, `NODE_NO_WARNINGS`. Build variables and `NODE_OPTIONS` are not passed (Node adds its own permission flags in the child). The allow-list stops *accidental* exposure only. A test can still read the runner's full environment through `/proc/<ancestor pid>/environ`, and `HOME` and `PATH` still let it find files the build user can read. So the real control is **no secrets in the build environment**: the Builds scope holds only `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`, all public, and Vera's check V1 verifies this.

## Consequences
* **Positive:**
  * An agent-written test can't change installed packages, function source, config or anything bundled later without failing the build, and a failed build deploys nothing.
  * The canary turns the sandbox into something the build checks every time. If a Node or Vitest upgrade weakens the permission model, the build goes red rather than silently unsafe.
  * There's no copy of the tree and no extra service, so it fits D1 and D3. It adds about 5 s to the suite and 1 s for the fingerprints.
* **Negative:**
  * The test step depends on an experimental Node feature and on Vitest's forks pool. Upgrading Node or Vitest needs the canary and meta-tests to stay green. The threads pool must not come back.
  * The gaps above remain. Exfiltration over the network and writes outside the repo are not stopped. The rule that keeps secrets off the Builds scope becomes load-bearing.
  * Tests that need a temp file must use `os.tmpdir()`. Writing next to the test fails.
  * `npm run test:raw` (plain Vitest) is for local runs only, and the canary fails there on purpose.
* **Neutral:**
  * `npm run test:guards` runs outside the sandbox, because it starts the runner itself. It only includes `tests/guards/**/*.meta.ts`, which is human-only.
  * Undoing this means setting `"test": "vitest run"` in `package.json` again. Do that only while `CONSOLE_APPROVE_ENABLED` is unset.

## Staged release
`CONSOLE_ENABLED` gates the Agents page. `CONSOLE_APPROVE_ENABLED` gates Approve on its own. Both are off unless set to exactly `"true"`, and both are checked before auth or any I/O (see `README.md` and `docs/decisions.md` D8 follow-ups). The order is:

1. Deploy with both unset.
2. Turn on `CONSOLE_ENABLED` and try chat and proposals as `super_admin`.
3. Vera has signed off this ADR (2026-12-01). Once V1 is confirmed, set `CONSOLE_APPROVE_ENABLED=true` and redeploy.

If the canary ever goes red, unset `CONSOLE_APPROVE_ENABLED` again until it's fixed.

## Sources
* Node.js permission model: https://nodejs.org/docs/latest-v22.x/api/permissions.html (flags `--permission`, `--allow-fs-read`, `--allow-fs-write`, `--allow-child-process`, `--allow-addons`, `--allow-worker`; no network control in v22).
* Vitest pools: https://vitest.dev/config/#pool
* Measurements and operating notes: [`../runbooks/build-sandbox.md`](../runbooks/build-sandbox.md). Threat model C6 and R2: [`../security/threat-model-v1.md`](../security/threat-model-v1.md).
