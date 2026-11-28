# GitHub REST: atomic multi-file commits (Git Data API)

Sources (API version 2026-03-10, read 2026-11-28): https://docs.github.com/en/rest/git/refs · https://docs.github.com/en/rest/git/trees · https://docs.github.com/en/rest/git/commits

1. **Get the branch head** — `GET /repos/{owner}/{repo}/git/ref/heads/main` → `object.sha`. Permission: Contents (read). Ref format is `heads/<branch>`.
2. **Get the head commit's tree** — `GET /repos/{owner}/{repo}/git/commits/{sha}` → `tree.sha`.
3. **Create a tree** — `POST /repos/{owner}/{repo}/git/trees` with `base_tree` (the head's tree SHA) and `tree: [{ path, mode, type, sha | content }]`. Modes: `100644` file, `100755` executable, `040000` subdirectory, `160000` submodule, `120000` symlink. `content` makes GitHub write the blob for you; `sha: null` **deletes** the path. "Entries defined in the tree parameter will overwrite items from base_tree with the same path." Permission: Contents (write).
   "If you use this endpoint to add, delete, or modify the file contents in a tree, you will need to commit the tree and then update a branch to point to the commit."
4. **Create a commit** — `POST /repos/{owner}/{repo}/git/commits` with `message` and `tree` (required), `parents: [headSha]`, optional `author`/`committer`. Returns `201` with the new commit `sha`. Errors: `404`, `409`, `422`. Permission: Contents (write).
5. **Move the branch** — `PATCH /repos/{owner}/{repo}/git/refs/heads/main` with `{ "sha": newCommitSha, "force": false }` (`force` defaults to false). A non-fast-forward update returns **422**: someone pushed to `main` in between → mark the proposal `conflict`. Permission: Contents (write) (+ Workflows (write) if the commit touches workflow files).

Why this way: all files land in one commit (no half-applied proposal), and `force: false` makes concurrent pushes fail safely. See `../examples/03-github-atomic-commit/`.
