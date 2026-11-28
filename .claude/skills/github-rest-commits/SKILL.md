---
name: github-rest-commits
description: "Commit approved changes to GitHub from a Netlify Function using a fine-grained PAT: Contents API for one file, Git Data API (trees, commits, refs) for atomic multi-file commits, conflict checks. Use when implementing or debugging the Approve commit."
metadata:
  roster-id: S18
  owner: agent-console-engineer
---

# GitHub REST commits

Token: `GITHUB_TOKEN`, fine-grained PAT, this repo only, **Contents: read and write**, no Workflows, no Pull requests (D2, D4). Headers on every call:
`Authorization: Bearer $GITHUB_TOKEN`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2026-03-10`.

## Read
- `GET /repos/{owner}/{repo}/contents/{path}?ref=main` → `content` (base64) and blob `sha`. ≤ 1 MB fully supported; refuse larger files.

## One file
- `PUT /repos/{owner}/{repo}/contents/{path}` with `message`, base64 `content`, `sha` (required when updating), `branch: "main"`, `committer`.
- Don't run PUT and DELETE contents calls in parallel; they conflict. Serial only.

## Several files (preferred: atomic)
1. `GET /git/ref/heads/main` → head commit SHA; `GET /git/commits/{sha}` → tree SHA.
2. `POST /git/trees` with `base_tree` = that tree and entries `{ path, mode: "100644", type: "blob", content }`; `sha: null` deletes a path.
3. `POST /git/commits` with `message`, `tree`, `parents: [head]`.
4. `PATCH /git/refs/heads/main` with `{ sha, force: false }`. A 422 means `main` moved: mark the proposal `conflict`.

## Rules
- Before committing, compare each file's current blob SHA with the proposal's `baseBlobSha`; any mismatch → `conflict`, no commit.
- Commit message: `[agent:<name>] <summary>` + `Proposal: <id>` + `Approved-by: console`.
- Paths must pass the allow-list again at approve time (see `approval-pipeline`). GitHub rejects `.github/workflows/*` without the Workflows permission; that's intended.
- Return only the commit SHA and URL to the browser; never raw responses or headers.
