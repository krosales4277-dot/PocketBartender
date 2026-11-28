// Run: node prove.ts — a tiny in-memory GitHub that enforces fast-forward-only ref updates.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { githubClient, commitProposal } from "./commit.ts";

const sha = (s: string) => createHash("sha1").update(s).digest("hex");
const blobs: Record<string, string> = { "src/lib/match.ts": "old\n", "docs/notes.md": "x\n" };
let head = { sha: sha("c1"), tree: sha("t1"), parents: [] as string[], files: { ...blobs } };
const commits = new Map([[head.sha, head]]);
const calls: string[] = [];
let sneakyPush = false;

const server = createServer(async (req, res) => {
  let b = ""; for await (const c of req) b += c; const body = b ? JSON.parse(b) : undefined;
  const url = new URL(req.url!, "http://x"); const p = url.pathname.replace("/repos/owner/PocketBartender", "");
  calls.push(`${req.method} ${p}`);
  assert.equal(req.headers["authorization"], "Bearer github_pat_TEST");
  assert.equal(req.headers["x-github-api-version"], "2026-03-10");
  const json = (status: number, data: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(data)); };
  if (req.method === "GET" && p === "/git/ref/heads/main") return json(200, { ref: "refs/heads/main", object: { sha: head.sha } });
  if (req.method === "GET" && p.startsWith("/contents/")) {
    const path = decodeURIComponent(p.slice("/contents/".length)); const c = commits.get(url.searchParams.get("ref")!)!;
    return c.files[path] === undefined ? json(404, {}) : json(200, { path, sha: sha(c.files[path]) });
  }
  if (req.method === "GET" && p.startsWith("/git/commits/")) { const c = commits.get(p.split("/").pop()!)!; return json(200, { sha: c.sha, tree: { sha: c.tree } }); }
  if (req.method === "POST" && p === "/git/trees") {
    const base = [...commits.values()].find(c => c.tree === body.base_tree)!; const files = { ...base.files };
    for (const e of body.tree) { if (e.sha === null) delete files[e.path]; else files[e.path] = e.content; }
    const t = sha(JSON.stringify(files)); (globalThis as any).trees ??= {}; (globalThis as any).trees[t] = files;
    return json(201, { sha: t });
  }
  if (req.method === "POST" && p === "/git/commits") {
    const c = { sha: sha(body.message + body.tree + body.parents), tree: body.tree, parents: body.parents, files: (globalThis as any).trees[body.tree] };
    commits.set(c.sha, c); return json(201, { sha: c.sha, tree: { sha: c.tree } });
  }
  if (req.method === "PATCH" && p === "/git/refs/heads/main") {
    if (sneakyPush) { const other = { sha: sha("other"), tree: head.tree, parents: [head.sha], files: head.files }; commits.set(other.sha, other); head = other; sneakyPush = false; }
    const c = commits.get(body.sha)!;
    if (!body.force && !c.parents.includes(head.sha)) return json(422, { message: "Update is not a fast forward" });
    head = c; return json(200, { ref: "refs/heads/main", object: { sha: c.sha } });
  }
  json(404, { message: "Not Found" });
});
await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
const gh = githubClient("github_pat_TEST", "owner/PocketBartender", `http://127.0.0.1:${(server.address() as any).port}`);
try {
  const files = [
    { path: "src/lib/match.ts", action: "update" as const, content: "new\n", baseBlobSha: sha("old\n") },
    { path: "src/lib/new.ts", action: "create" as const, content: "export {};\n" },
    { path: "docs/notes.md", action: "delete" as const, baseBlobSha: sha("x\n") },
  ];
  const r1 = await commitProposal(gh, files, "[agent:mobile-pwa-expert] Rank exact matches first\n\nProposal: p_0001\nApproved-by: console");
  assert.equal(r1.status, "committed");
  assert.deepEqual(head.files, { "src/lib/match.ts": "new\n", "src/lib/new.ts": "export {};\n" }, "all three changes in ONE commit");
  assert.deepEqual(calls.filter(c => !c.startsWith("GET /contents")), ["GET /git/ref/heads/main", "GET /git/commits/" + commits.get(head.parents[0])!.sha, "POST /git/trees", "POST /git/commits", "PATCH /git/refs/heads/main"]);

  // Stale proposal: based on the old blob → conflict, nothing committed.
  const before = head.sha;
  assert.deepEqual(await commitProposal(gh, [files[0]], "stale"), { status: "conflict", reason: "src/lib/match.ts changed since the proposal" });
  assert.equal(head.sha, before);

  // Someone pushes between our commit and the ref update → 422 → conflict (force:false protects main).
  sneakyPush = true;
  const r3 = await commitProposal(gh, [{ path: "src/lib/other.ts", action: "create", content: "1\n" }], "race");
  assert.deepEqual(r3, { status: "conflict", reason: "main moved while committing (not a fast-forward)" });
  console.log("PASS 03-github-atomic-commit: atomic 3-file commit; stale base and racing push both become conflicts");
} finally { server.close(); }
