---
name: approval-pipeline
description: "Pocket Bartender's propose → review → Approve → commit to main → redeploy pipeline: proposal records, server-side path allow-list, content checks, state machine, audit trail, idempotency. Use when building or changing anything about agent-proposed code changes."
metadata:
  roster-id: S19
  owner: agent-console-engineer
---

# Approval pipeline

Agents **propose**; only the lead's **Approve** commits, straight to `main` (D4), which triggers a Netlify deploy. Details: `docs/04-agent-console.md` §6–7.

## Switches, limits (built, 2026-11-29)
- `CONSOLE_ENABLED` (exactly `true`; unset = off; checked before auth) gates every `/api/console/*` function. `CONSOLE_APPROVE_ENABLED` (exactly `true`; unset = off) gates Approve only: turn on only after the sandboxed `npm test` (ADR 0003, `docs/runbooks/build-sandbox.md`) is merged and `security-expert` signs off. With it off, proposals stay readable and Reject works; the UI shows Approve disabled with the reason.
- **No background jobs in v1** (D8 follow-up): chat is streamed with a `continue` event plus `propose_change`; no `console-jobs`, no `agent-run-background`, no `INTERNAL_JOB_SECRET`. Revisit in v1.1.
- Budgets (Blobs store `budgets`): `DAILY_TOKEN_BUDGET` required (missing → 503 `budget_not_configured`, fail closed; used up → 429 + `Retry-After`). Per-user daily limits in code: vision 30, messages 200, proposals 20.
- Agent-written tests run in the build, so the build runs tests sandboxed and ends with a tree-clean check; `tests/guards/**` is human-only.

## Proposal record (Blobs `proposals`, strong)
`{ id, agent, createdAt, status, baseCommit, summary, files: [{ path, action: create|update|delete, content?, baseBlobSha? }] }`
States: `pending → approving → committed`, or `rejected`, `conflict`, `error`. Transitions use `onlyIfMatch` (etag).

## Path allow-list (server code, default deny)
- Source of truth: `WRITE_DENY` in `netlify/functions/_shared/allowlist.ts`; read it before changing this list. Write allowed roughly under `src/`, `public/`, `tests/`, `docs/`, `index.html`, minus the deny list.
- Also write-denied (WRITE_DENY): `src/auth/**`, `docs/adr/**`, `docs/runbooks/**`, `docs/security/**`, `docs/06-auth-and-roles.md`, `tests/functions|sql|security|guards/**`, `tsconfig*.json` / `jsconfig*.json` and `package.json` at any depth (esbuild reads the nearest one, B4-ter), plus vite/vitest/playwright/eslint configs, `public/*.js` (incl. `_headers`, `_redirects`, `sw.js`), and `src/lib/match.*`, `src/lib/ingredients.*`, `src/data/classic-picks.*` at any extension or as folders, plus their tests.
- Always denied: `netlify/**`, `netlify.toml`, `.github/**`, `.claude/**`, `CLAUDE.md`, `package.json`, lockfiles, `.env*`, key files, `node_modules/**`.
- Path checks: relative, no `..`, no leading `/`, no `\`, no control chars or `%`-encoding, POSIX-normalised, case-sensitive, ≤ 200 chars.
- Limits: ≤ 10 files, ≤ 200 KB each, UTF-8 text.
- Content flags (reject): `sk-ant-`, `github_pat_`, `ghp_`, `sb_secret_`, `service_role`, `SUPABASE_SECRET`, `-----BEGIN`, `process.env`, new external `fetch(` origins (the Supabase client is created only in `src/lib/supabase.ts`, outside agent edits).

## Approve (server only)
0. `CONSOLE_ENABLED` → `CONSOLE_APPROVE_ENABLED` (both before request checks, auth, Blobs or GitHub). 1. `Sec-Fetch-Site` + Origin + custom header, then Supabase token + `super_admin` (read from `profiles`) + **recent sign-in ≤ 5 min** (D7/D8 #7; `requireRecentSuperAdmin`, skill `supabase-jwt-in-functions`). 2. `pending → approving` with etag. 3. Re-run every allow-list and content check (also denied: `src/shared/**`, `sw/**`, `src/pages/console/**`, `docs/decisions.md`, `tests/guards/**`). 4. Base-SHA conflict check. 5. Commit (see `github-rest-commits`). 6. Store SHA, `committed`. 7. Show deploy link.

## Rules
- Checks run twice: when proposed and when approved.
- Approve is idempotent: double clicks and retries produce one commit.
- Every step is logged to the proposal record (audit trail).
- Changes to denied paths are done by a human in a normal session, never through the console.
