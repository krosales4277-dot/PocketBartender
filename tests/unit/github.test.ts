// Atomic commit to main via the Git Data API, against a local in-memory GitHub (fast-forward only).
// The real fetch talks to 127.0.0.1 through GITHUB_API_URL, as QA's mock will.
import { createHash } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  GitHubError,
  buildCommitMessage,
  commitFiles,
  createGitHubClient,
  githubConfigFromEnv,
  isSafeRepoPath,
  readTextFile,
  type FileChange,
  type GitHubConfig,
} from "../../netlify/functions/_shared/github";

const sha = (s: string) => createHash("sha1").update(s).digest("hex");
const TOKEN = "test-token-not-real";

type Commit = { sha: string; tree: string; parents: string[]; message: string; files: Record<string, string> };

class FakeGitHub {
  commits = new Map<string, Commit>();
  trees = new Map<string, Record<string, string>>();
  head: Commit;
  calls: string[] = [];
  authHeaders = new Set<string>();
  apiVersions = new Set<string>();
  /** Push another commit to main right before our PATCH lands. */
  sneakyPush = false;
  /** Apply the PATCH but drop the connection, as if the response was lost. */
  dropPatchResponse = false;
  failNext: { method: string; status: number; body: unknown } | null = null;
  server: Server;

  constructor(files: Record<string, string>) {
    const tree = sha(JSON.stringify(files));
    this.trees.set(tree, files);
    this.head = { sha: sha("c0"), tree, parents: [], message: "init", files };
    this.commits.set(this.head.sha, this.head);
    this.server = createServer(async (req, res) => {
      let raw = "";
      for await (const c of req) raw += String(c);
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const url = new URL(req.url ?? "/", "http://x");
      const p = url.pathname.replace("/repos/owner/PocketBartender", "");
      this.calls.push(`${req.method} ${p.startsWith("/contents/") ? "/contents/*" : p.startsWith("/git/commits/") ? "/git/commits/:sha" : p}`);
      this.authHeaders.add(String(req.headers.authorization));
      this.apiVersions.add(String(req.headers["x-github-api-version"]));
      const json = (status: number, data: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(data));
      };
      if (this.failNext && this.failNext.method === req.method) {
        const f = this.failNext;
        this.failNext = null;
        return json(f.status, f.body);
      }
      if (req.method === "GET" && p === "/git/ref/heads/main") return json(200, { ref: "refs/heads/main", object: { sha: this.head.sha } });
      if (req.method === "GET" && p === "/commits") {
        const list: Commit[] = [];
        for (let c: Commit | undefined = this.head; c && list.length < 30; c = this.commits.get(c.parents[0] ?? "")) list.push(c);
        return json(200, list.map((c) => ({ sha: c.sha, commit: { message: c.message } })));
      }
      if (req.method === "GET" && p.startsWith("/contents/")) {
        const path = decodeURIComponent(p.slice("/contents/".length));
        const c = this.commits.get(url.searchParams.get("ref") ?? "");
        const content = c?.files[path];
        if (content === undefined) return json(404, { message: "Not Found" });
        return json(200, { type: "file", path, sha: sha(content), size: content.length, encoding: "base64", content: Buffer.from(content).toString("base64") });
      }
      if (req.method === "GET" && p.startsWith("/git/commits/")) {
        const c = this.commits.get(p.split("/").pop() ?? "");
        return c ? json(200, { sha: c.sha, tree: { sha: c.tree } }) : json(404, {});
      }
      if (req.method === "POST" && p === "/git/trees") {
        const base = this.trees.get(String(body.base_tree));
        if (!base) return json(422, {});
        const files = { ...base };
        for (const e of body.tree as { path: string; sha?: null; content?: string }[]) {
          if (e.sha === null) delete files[e.path];
          else files[e.path] = String(e.content);
        }
        const t = sha(JSON.stringify(files));
        this.trees.set(t, files);
        return json(201, { sha: t });
      }
      if (req.method === "POST" && p === "/git/commits") {
        const files = this.trees.get(String(body.tree)) ?? {};
        const c: Commit = { sha: sha(`${String(body.message)}${String(body.tree)}${String(body.parents)}${this.commits.size}`), tree: String(body.tree), parents: body.parents as string[], message: String(body.message), files };
        this.commits.set(c.sha, c);
        return json(201, { sha: c.sha, tree: { sha: c.tree }, html_url: `https://github.com/owner/PocketBartender/commit/${c.sha}` });
      }
      if (req.method === "PATCH" && p === "/git/refs/heads/main") {
        if (this.sneakyPush) {
          this.sneakyPush = false;
          const other: Commit = { ...this.head, sha: sha("other"), parents: [this.head.sha], message: "someone else" };
          this.commits.set(other.sha, other);
          this.head = other;
        }
        const c = this.commits.get(String(body.sha));
        if (!c) return json(422, {});
        if (body.force !== false || !c.parents.includes(this.head.sha)) return json(422, { message: "Update is not a fast forward" });
        this.head = c;
        if (this.dropPatchResponse) {
          this.dropPatchResponse = false;
          return req.socket.destroy();
        }
        return json(200, { ref: "refs/heads/main", object: { sha: c.sha } });
      }
      json(404, { message: "Not Found" });
    });
  }
  async start(): Promise<string> {
    await new Promise<void>((r) => this.server.listen(0, "127.0.0.1", r));
    return `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
  }
}

let gh: FakeGitHub;
let cfg: GitHubConfig;
beforeEach(async () => {
  gh = new FakeGitHub({ "src/lib/match.ts": "old\n", "docs/notes.md": "x\n", "README.md": "hi\n" });
  const apiUrl = await gh.start();
  cfg = githubConfigFromEnv({ GITHUB_TOKEN: TOKEN, GITHUB_REPO: "owner/PocketBartender", GITHUB_BRANCH: "main", GITHUB_API_URL: apiUrl });
});
afterEach(() => gh.server.close());

const threeFiles: FileChange[] = [
  { path: "src/lib/match.ts", action: "update", content: "new\n", baseBlobSha: sha("old\n") },
  { path: "src/lib/new.ts", action: "create", content: "export {};\n" },
  { path: "docs/notes.md", action: "delete", baseBlobSha: sha("x\n") },
];

describe("commitFiles", () => {
  it("commits create, update and delete in ONE fast-forward commit, in the documented call order", async () => {
    const before = gh.head.sha;
    const r = await commitFiles(cfg, { files: threeFiles, agent: "mobile-pwa-expert", summary: "Rank exact matches first", proposalId: "p_0001" });
    expect(r).toEqual({ status: "committed", sha: gh.head.sha, url: `https://github.com/owner/PocketBartender/commit/${gh.head.sha}`, alreadyCommitted: false });
    expect(gh.head.parents).toEqual([before]);
    expect(gh.head.files).toEqual({ "src/lib/match.ts": "new\n", "src/lib/new.ts": "export {};\n", "README.md": "hi\n" });
    expect(gh.head.message).toBe("[agent:mobile-pwa-expert] Rank exact matches first\n\nProposal: p_0001\nApproved-by: console");
    expect(gh.calls).toEqual([
      "GET /git/ref/heads/main",
      "GET /commits",
      "GET /contents/*",
      "GET /contents/*",
      "GET /contents/*",
      "GET /git/commits/:sha",
      "POST /git/trees",
      "POST /git/commits",
      "PATCH /git/refs/heads/main",
    ]);
    expect([...gh.authHeaders]).toEqual([`Bearer ${TOKEN}`]);
    expect([...gh.apiVersions]).toEqual(["2026-03-10"]);
  });

  it("returns only the SHA and URL: no token, headers or raw GitHub fields", async () => {
    const r = await commitFiles(cfg, { files: [threeFiles[1] as FileChange], agent: "qa-engineer", summary: "Add file", proposalId: "p_0002" });
    expect(Object.keys(r).sort()).toEqual(["alreadyCommitted", "sha", "status", "url"]);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it("reports a conflict and writes nothing when a file changed since the proposal", async () => {
    const before = gh.head.sha;
    const stale: FileChange = { path: "src/lib/match.ts", action: "update", content: "mine\n", baseBlobSha: sha("older\n") };
    expect(await commitFiles(cfg, { files: [stale], agent: "qa-engineer", summary: "x", proposalId: "p_0003" })).toEqual({
      status: "conflict", reason: "src/lib/match.ts changed since the proposal", path: "src/lib/match.ts" });
    expect(gh.head.sha).toBe(before);
    expect(gh.calls.some((c) => c.startsWith("POST") || c.startsWith("PATCH"))).toBe(false);
  });

  it("reports a conflict when a 'create' target already exists, or an update target was deleted", async () => {
    expect(await commitFiles(cfg, { files: [{ path: "README.md", action: "create", content: "x" }], agent: "qa-engineer", summary: "x", proposalId: "p_0004" }))
      .toMatchObject({ status: "conflict", path: "README.md" });
    expect(await commitFiles(cfg, { files: [{ path: "src/gone.ts", action: "update", content: "x", baseBlobSha: sha("x") }], agent: "qa-engineer", summary: "x", proposalId: "p_0005" }))
      .toMatchObject({ status: "conflict", path: "src/gone.ts" });
  });

  it("turns a racing push (non-fast-forward 422) into a conflict and leaves the other push in place", async () => {
    gh.sneakyPush = true;
    const r = await commitFiles(cfg, { files: [{ path: "src/lib/other.ts", action: "create", content: "1\n" }], agent: "qa-engineer", summary: "race", proposalId: "p_0006" });
    expect(r).toEqual({ status: "conflict", reason: "main moved while committing" });
    expect(gh.head.message).toBe("someone else");
  });

  it("is idempotent per proposal: a retry after a lost response returns the same commit and doesn't commit again", async () => {
    gh.dropPatchResponse = true;
    const input = { files: threeFiles, agent: "mobile-pwa-expert", summary: "Rank", proposalId: "p_0007" };
    await expect(commitFiles(cfg, input)).rejects.toMatchObject({ code: "github_unavailable" });
    const landed = gh.head.sha;
    const commitsBefore = gh.commits.size;
    const retry = await commitFiles(cfg, input);
    expect(retry).toEqual({ status: "committed", sha: landed, url: expect.stringContaining(landed), alreadyCommitted: true });
    expect(gh.commits.size).toBe(commitsBefore);
    // A second, separate double click also returns the same commit.
    expect(await commitFiles(cfg, input)).toMatchObject({ sha: landed, alreadyCommitted: true });
  });

  it("does not treat a different proposal id with a shared prefix as already committed", async () => {
    await commitFiles(cfg, { files: [{ path: "src/a.ts", action: "create", content: "a" }], agent: "qa-engineer", summary: "a", proposalId: "p_10" });
    const r = await commitFiles(cfg, { files: [{ path: "src/b.ts", action: "create", content: "b" }], agent: "qa-engineer", summary: "b", proposalId: "p_1" });
    expect(r).toMatchObject({ status: "committed", alreadyCommitted: false });
  });

  it("maps GitHub failures to generic errors with no upstream body", async () => {
    gh.failNext = { method: "POST", status: 403, body: { message: "Resource not accessible by personal access token (secret detail)" } };
    const err = await commitFiles(cfg, { files: [{ path: "src/x.ts", action: "create", content: "x" }], agent: "qa-engineer", summary: "x", proposalId: "p_0008" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(GitHubError);
    expect(err).toMatchObject({ code: "github_auth", status: 502 });
    expect((err as GitHubError).message).not.toMatch(/secret detail|accessible/);
    expect((err as GitHubError).logDetail).toBe("POST tree: HTTP 403");
  });

  it("refuses unsafe paths, duplicates, too many files, oversized content and updates without a base SHA before any call", async () => {
    const bad: FileChange[][] = [
      [{ path: "../netlify.toml", action: "create", content: "x" }],
      [{ path: "/etc/passwd", action: "create", content: "x" }],
      [{ path: "src\\a.ts", action: "create", content: "x" }],
      [{ path: "%2e%2e/x", action: "create", content: "x" }],
      [{ path: "src/a.ts?ref=x", action: "create", content: "x" }],
      [{ path: "src/a.ts", action: "create", content: "x" }, { path: "src/a.ts", action: "create", content: "y" }],
      Array.from({ length: 11 }, (_, i) => ({ path: `src/f${i}.ts`, action: "create" as const, content: "x" })),
      [{ path: "src/big.ts", action: "create", content: "x".repeat(300 * 1024) }],
      [{ path: "src/lib/match.ts", action: "update", content: "x" }],
      [{ path: "src/lib/match.ts", action: "create" }],
    ];
    for (const files of bad) {
      await expect(commitFiles(cfg, { files, agent: "qa-engineer", summary: "x", proposalId: "p_0009" })).rejects.toBeInstanceOf(GitHubError);
    }
    expect(gh.calls).toEqual([]);
  });
});

describe("config, messages and reads", () => {
  it("reads config from env, defaults to api.github.com and main, and never puts values in errors", () => {
    const c = githubConfigFromEnv({ GITHUB_TOKEN: TOKEN, GITHUB_REPO: "owner/PocketBartender" });
    expect(c).toMatchObject({ owner: "owner", repo: "PocketBartender", branch: "main", apiUrl: "https://api.github.com" });
    for (const env of [
      { GITHUB_REPO: "owner/PocketBartender" },
      { GITHUB_TOKEN: TOKEN, GITHUB_REPO: "not a repo" },
      { GITHUB_TOKEN: TOKEN, GITHUB_REPO: "o/r", GITHUB_API_URL: "http://evil.example.com" },
      { GITHUB_TOKEN: TOKEN, GITHUB_REPO: "o/r", GITHUB_BRANCH: "../x" },
    ]) {
      let err: unknown;
      try {
        githubConfigFromEnv(env);
      } catch (e) {
        err = e;
      }
      expect(err).toMatchObject({ code: "github_config" });
      expect(JSON.stringify(err) + String(err)).not.toContain(TOKEN);
    }
  });

  it("builds the audit commit message from a single cleaned summary line", () => {
    expect(buildCommitMessage("mixology-expert", "Fix sour\nbalance\u0007  rules", "p_7f3c")).toBe(
      "[agent:mixology-expert] Fix sour balance rules\n\nProposal: p_7f3c\nApproved-by: console");
    expect(() => buildCommitMessage("Bad Agent", "x", "p_1")).toThrow(GitHubError);
    expect(() => buildCommitMessage("qa-engineer", "x", "p 1\nProposal: other")).toThrow(GitHubError);
  });

  it("reads a UTF-8 file and its blob SHA at a ref, and returns null for missing files", async () => {
    const client = createGitHubClient(cfg);
    expect(await readTextFile(client, "src/lib/match.ts", gh.head.sha)).toEqual({ sha: sha("old\n"), text: "old\n" });
    expect(await readTextFile(client, "src/missing.ts", gh.head.sha)).toBeNull();
  });

  it("accepts ordinary repo paths and rejects tricky ones", () => {
    expect(isSafeRepoPath("src/pages/console/index.ts")).toBe(true);
    for (const p of ["", "a//b", "./a", "a/../b", "a/", "a\u0000b", "x".repeat(201)]) expect(isSafeRepoPath(p), p).toBe(false);
  });
});
