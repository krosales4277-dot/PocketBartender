---
name: approval-pipeline
description: "Pocket Bartender's propose → review → Approve → commit to main → redeploy pipeline: proposal records, server-side path allow-list, content checks, state machine, audit trail, idempotency. Use when building or changing anything about agent-proposed code changes."
metadata:
  roster-id: S19
  owner: agent-console-engineer
---

# Approval pipeline

Agents **propose**; only the lead's **Approve** commits, straight to `main` (D4), which triggers a Netlify deploy. Details: `docs/04-agent-console.md` §6–7.

## Proposal record (Blobs `proposals`, strong)
`{ id, agent, createdAt, status, baseCommit, summary, files: [{ path, action: create|update|delete, content?, baseBlobSha? }] }`
States: `pending → approving → committed`, or `rejected`, `conflict`, `error`. Transitions use `onlyIfMatch` (etag).

## Path allow-list (server code, default deny)
- Write allowed: `src/**`, `public/**` except `_headers`, `_redirects`, `sw.js`; `tests/**`; `docs/**`; `index.html`.
- Always denied: `netlify/**`, `netlify.toml`, `.github/**`, `.claude/**`, `CLAUDE.md`, `package.json`, lockfiles, `.env*`, key files, `node_modules/**`.
- Path checks: relative, no `..`, no leading `/`, no `\`, no control chars or `%`-encoding, POSIX-normalised, case-sensitive, ≤ 200 chars.
- Limits: ≤ 10 files, ≤ 200 KB each, UTF-8 text.
- Content flags (reject): `sk-ant-`, `github_pat_`, `ghp_`, `sb_secret_`, `service_role`, `SUPABASE_SECRET`, `-----BEGIN`, `process.env`, new external `fetch(` origins (the Supabase client is created only in `src/lib/supabase.ts`, outside agent edits).

## Approve (server only)
1. `Sec-Fetch-Site` + Origin + custom header, then Supabase token + `super_admin` (read from `profiles`) + sign-in ≤ 5 min (D7, skill `supabase-jwt-in-functions`). 2. `pending → approving` with etag. 3. Re-run every allow-list and content check. 4. Base-SHA conflict check. 5. Commit (see `github-rest-commits`). 6. Store SHA, `committed`. 7. Show deploy link.

## Rules
- Checks run twice: when proposed and when approved.
- Approve is idempotent: double clicks and retries produce one commit.
- Every step is logged to the proposal record (audit trail).
- Changes to denied paths are done by a human in a normal session, never through the console.
