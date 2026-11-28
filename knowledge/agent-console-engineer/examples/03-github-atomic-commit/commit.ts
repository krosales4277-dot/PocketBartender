// Example 3: commit an approved proposal to main atomically with the Git Data API.
// ref → commit → tree(base_tree) → commit(parents) → PATCH ref (force:false).
// Docs: ../../docs/github-git-data-commits.md, ../../docs/github-contents-api.md
export type FileChange = { path: string; action: "create" | "update" | "delete"; content?: string; baseBlobSha?: string };
export type CommitResult = { status: "committed"; sha: string } | { status: "conflict"; reason: string };

export function githubClient(token: string, repo: string, apiBase = "https://api.github.com") {
  return async function gh(method: string, path: string, body?: unknown) {
    const res = await fetch(`${apiBase}/repos/${repo}${path}`, {
      method,
      headers: { Accept: "application/vnd.github+json", Authorization: `Bearer ${token}`, "X-GitHub-Api-Version": "2026-03-10", "User-Agent": "PocketBartender-Console" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    });
    const json = res.status === 204 ? null : await res.json();
    return { status: res.status, json };
  };
}

export async function commitProposal(gh: ReturnType<typeof githubClient>, files: FileChange[], message: string, branch = "main"): Promise<CommitResult> {
  const ref = await gh("GET", `/git/ref/heads/${branch}`);
  if (ref.status !== 200) throw new Error(`get ref failed: ${ref.status}`);
  const headSha: string = ref.json.object.sha;

  // Conflict check: every updated/deleted file must still have the blob SHA the proposal was based on.
  for (const f of files.filter(f => f.action !== "create")) {
    const cur = await gh("GET", `/contents/${encodeURIComponent(f.path).replace(/%2F/g, "/")}?ref=${headSha}`);
    if (cur.status !== 200 || cur.json.sha !== f.baseBlobSha) return { status: "conflict", reason: `${f.path} changed since the proposal` };
  }

  const head = await gh("GET", `/git/commits/${headSha}`);
  const tree = await gh("POST", `/git/trees`, {
    base_tree: head.json.tree.sha,
    tree: files.map(f => f.action === "delete"
      ? { path: f.path, mode: "100644", type: "blob", sha: null }                 // sha: null deletes
      : { path: f.path, mode: "100644", type: "blob", content: f.content }),
  });
  if (tree.status !== 201) throw new Error(`create tree failed: ${tree.status}`);
  const commit = await gh("POST", `/git/commits`, { message, tree: tree.json.sha, parents: [headSha] });
  if (commit.status !== 201) throw new Error(`create commit failed: ${commit.status}`);
  const update = await gh("PATCH", `/git/refs/heads/${branch}`, { sha: commit.json.sha, force: false });
  if (update.status === 422) return { status: "conflict", reason: "main moved while committing (not a fast-forward)" };
  if (update.status !== 200) throw new Error(`update ref failed: ${update.status}`);
  return { status: "committed", sha: commit.json.sha };
}
