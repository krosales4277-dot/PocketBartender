# Runbook: the sandboxed test run

> Owner: `netlify-engineer` (Ruben). Needed for: switching on Approve in production (threat model C6 / R2, ADR 0002 section 8, Vera's C-1a). The ADR text is for `software-architect` to write; this note is the measured design.

## Why

`npm run build` runs Vitest, and agents may propose tests (`tests/`). A test is code that runs at build time with the build's file access. It must not be able to change `node_modules`, the source tree or anything that is bundled afterwards.

## Design (three layers)

| Layer | What | Where |
|---|---|---|
| 1. Permission model | Vitest runs as `node --permission --allow-fs-read=* --allow-fs-write=<one fresh temp dir> --allow-child-process --allow-addons ... vitest run --pool=forks --configLoader=native`. Writes anywhere else (`node_modules`, `src`, `netlify`, `netlify.toml`, the repo root) throw `ERR_ACCESS_DENIED`. Node processes a test starts inherit the same limits. | `scripts/run-tests-sandboxed.mjs` (`npm test`) |
| 2. Integrity check | Before and after the run, `node_modules` and `knowledge/node_modules` are fingerprinted (every path, type, size and mtime, about 1 s). Any difference fails the step. Vite/Vitest cache folders (`.vite`, `.vite-temp`, `.vitest-cache`) are skipped. The runner also kills the test process group when it ends. | same script |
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
- A background process that outlives the test run is killed with the process group; one that detaches itself with `setsid` is not (no tool in the Free-plan build container to prevent it).

## Guard tests

| Test | Runs in | Proves |
|---|---|---|
| `tests/guards/sandbox-canary.test.ts` | `npm test` (inside the sandbox) | Writes to `node_modules`, `src`, `netlify/functions`, `public`, `tests`, `scripts`, `docs`, the repo root and existing files (`netlify.toml`, `package.json`) are denied; only the temp dir is writable; a node child process is restricted too. Fails if `PB_SANDBOX` is unset (bare `vitest` / `npm run test:raw`). |
| `tests/guards/sandbox-runner.meta.ts` | `npm run test:guards` (plain Vitest, part of `npm run check`) | Builds a throwaway project and runs hostile tests through the real runner: a write into `node_modules` or `src` fails the build and leaves no file; a swallowed error still leaves no file; a shell escape into `node_modules` is caught by the fingerprint; the fingerprint reacts to add, resize, touch and remove. |
| `tests/unit/tree-clean.test.ts` | `npm test` | Layer 3, including unexpected ignored files. |

`tests/guards/` is denied to the Agent Console (Vera's allow-list), so agents cannot edit these tests.

## Operate

- Run the suite as the build does: `npm test`. Expect `test:sandboxed: tests passed, node_modules unchanged`.
- Plain `npm run test:raw` is for quick local runs only; the canary is expected to fail there.
- If a legitimate new test needs a temp file, it writes under `os.tmpdir()` (the runner points `TMPDIR` at the allowed folder).
- If Node changes the permission flags (the warnings say the model is still under development), re-run the canary; a red canary means the sandbox no longer holds, and Approve stays off (`CONSOLE_APPROVE_ENABLED` unset).
- Undo: set `"test": "vitest run"` again in `package.json`. Do not do this while Approve is on.
