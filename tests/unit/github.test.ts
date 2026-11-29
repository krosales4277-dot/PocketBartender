// Atomic commit to main via the Git Data API, against the in-memory FakeGitHub (fast-forward only) reached
// through a loopback GITHUB_API_URL, which github.ts honours only under `netlify dev`.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_GITHUB_API_URL,
  GitHubError,
  apiUrlFromEnv,
  buildCommitMessage,
  commitFiles,
  createGitHubClient,
  getBranchHead,
  githubConfigFromEnv,
  isSafeRepoPath,
  readRepoFile,
  readTextFile,
  type FileChange,
  type GitHubConfig,
} from "../../netlify/functions/_shared/github";
import { FAKE_GITHUB_URL, FakeGitHub, sha1 as sha } from "../helpers/fake-github";

const TOKEN = "test-token-not-real";
const DEV_ENV = { GITHUB_TOKEN: TOKEN, GITHUB_REPO: "owner/PocketBartender", GITHUB_BRANCH: "main", GITHUB_API_URL: FAKE_GITHUB_URL, NETLIFY_DEV: "true" };

let gh: FakeGitHub;
let cfg: GitHubConfig;
beforeEach(() => {
  gh = new FakeGitHub({ "src/lib/match.ts": "old\n", "docs/notes.md": "x\n", "README.md": "hi\n", "public/icon.png": Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0xfe]) });
  cfg = githubConfigFromEnv(DEV_ENV);
});
afterEach(() => undefined);

const commit = (c: GitHubConfig, input: Parameters<typeof commitFiles>[1]) => commitFiles(c, input, gh.fetch);

const threeFiles: FileChange[] = [
  { path: "src/lib/match.ts", action: "update", content: "new\n", baseBlobSha: sha("old\n") },
  { path: "src/lib/new.ts", action: "create", content: "export {};\n" },
  { path: "docs/notes.md", action: "delete", baseBlobSha: sha("x\n") },
];

describe("commitFiles", () => {
  it("commits create, update and delete in ONE fast-forward commit, in the documented call order", async () => {
    const before = gh.head.sha;
    const r = await commit(cfg, { files: threeFiles, agent: "mobile-pwa-expert", summary: "Rank exact matches first", proposalId: "p_0001" });
    expect(r).toEqual({ status: "committed", sha: gh.head.sha, url: `https://github.com/owner/PocketBartender/commit/${gh.head.sha}`, alreadyCommitted: false });
    expect(gh.head.parents).toEqual([before]);
    expect(gh.head.files).toEqual({ "src/lib/match.ts": "new\n", "src/lib/new.ts": "export {};\n", "README.md": "hi\n", "public/icon.png": expect.any(Buffer) });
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
    const r = await commit(cfg, { files: [threeFiles[1] as FileChange], agent: "qa-engineer", summary: "Add file", proposalId: "p_0002" });
    expect(Object.keys(r).sort()).toEqual(["alreadyCommitted", "sha", "status", "url"]);
    expect(JSON.stringify(r)).not.toContain(TOKEN);
  });

  it("reports a conflict and writes nothing when a file changed since the proposal", async () => {
    const before = gh.head.sha;
    const stale: FileChange = { path: "src/lib/match.ts", action: "update", content: "mine\n", baseBlobSha: sha("older\n") };
    expect(await commit(cfg, { files: [stale], agent: "qa-engineer", summary: "x", proposalId: "p_0003" })).toEqual({
      status: "conflict", reason: "src/lib/match.ts changed since the proposal", path: "src/lib/match.ts" });
    expect(gh.head.sha).toBe(before);
    expect(gh.calls.some((c) => c.startsWith("POST") || c.startsWith("PATCH"))).toBe(false);
  });

  it("reports a conflict when a 'create' target already exists, or an update target was deleted", async () => {
    expect(await commit(cfg, { files: [{ path: "README.md", action: "create", content: "x" }], agent: "qa-engineer", summary: "x", proposalId: "p_0004" }))
      .toMatchObject({ status: "conflict", path: "README.md" });
    expect(await commit(cfg, { files: [{ path: "src/gone.ts", action: "update", content: "x", baseBlobSha: sha("x") }], agent: "qa-engineer", summary: "x", proposalId: "p_0005" }))
      .toMatchObject({ status: "conflict", path: "src/gone.ts" });
  });

  it("turns a racing push (non-fast-forward 422) into a conflict and leaves the other push in place", async () => {
    gh.sneakyPush = true;
    const r = await commit(cfg, { files: [{ path: "src/lib/other.ts", action: "create", content: "1\n" }], agent: "qa-engineer", summary: "race", proposalId: "p_0006" });
    expect(r).toEqual({ status: "conflict", reason: "main moved while committing" });
    expect(gh.head.message).toBe("someone else");
  });

  it("is idempotent per proposal: a retry after a lost response returns the same commit and doesn't commit again", async () => {
    gh.dropPatchResponse = true;
    const input = { files: threeFiles, agent: "mobile-pwa-expert", summary: "Rank", proposalId: "p_0007" };
    await expect(commit(cfg, input)).rejects.toMatchObject({ code: "github_unavailable" });
    const landed = gh.head.sha;
    const commitsBefore = gh.commits.size;
    const retry = await commit(cfg, input);
    expect(retry).toEqual({ status: "committed", sha: landed, url: expect.stringContaining(landed), alreadyCommitted: true });
    expect(gh.commits.size).toBe(commitsBefore);
    // A second, separate double click also returns the same commit.
    expect(await commit(cfg, input)).toMatchObject({ sha: landed, alreadyCommitted: true });
  });

  it("does not treat a different proposal id with a shared prefix as already committed", async () => {
    await commit(cfg, { files: [{ path: "src/a.ts", action: "create", content: "a" }], agent: "qa-engineer", summary: "a", proposalId: "p_10" });
    const r = await commit(cfg, { files: [{ path: "src/b.ts", action: "create", content: "b" }], agent: "qa-engineer", summary: "b", proposalId: "p_1" });
    expect(r).toMatchObject({ status: "committed", alreadyCommitted: false });
  });

  it("maps GitHub failures to generic errors with no upstream body", async () => {
    gh.failNext = { method: "POST", status: 403, body: { message: "Resource not accessible by personal access token (secret detail)" } };
    const err = await commit(cfg, { files: [{ path: "src/x.ts", action: "create", content: "x" }], agent: "qa-engineer", summary: "x", proposalId: "p_0008" }).catch((e: unknown) => e);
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
      await expect(commit(cfg, { files, agent: "qa-engineer", summary: "x", proposalId: "p_0009" })).rejects.toBeInstanceOf(GitHubError);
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
    const client = createGitHubClient(cfg, gh.fetch);
    expect(await readTextFile(client, "src/lib/match.ts", gh.head.sha)).toEqual({ sha: sha("old\n"), text: "old\n" });
    expect(await readTextFile(client, "src/missing.ts", gh.head.sha)).toBeNull();
  });

  it("accepts ordinary repo paths and rejects tricky ones", () => {
    expect(isSafeRepoPath("src/pages/console/index.ts")).toBe(true);
    for (const p of ["", "a//b", "./a", "a/../b", "a/", "a\u0000b", "x".repeat(201)]) expect(isSafeRepoPath(p), p).toBe(false);
  });
});

describe("GITHUB_API_URL override (D8 follow-up, threat model rule 11)", () => {
  it("is ignored in production: without NETLIFY_DEV=true the API base stays api.github.com", () => {
    expect(apiUrlFromEnv({ GITHUB_API_URL: FAKE_GITHUB_URL })).toBe(DEFAULT_GITHUB_API_URL);
    expect(apiUrlFromEnv({ GITHUB_API_URL: FAKE_GITHUB_URL, NETLIFY_DEV: "1" })).toBe(DEFAULT_GITHUB_API_URL);
    expect(githubConfigFromEnv({ ...DEV_ENV, NETLIFY_DEV: undefined }).apiUrl).toBe(DEFAULT_GITHUB_API_URL);
  });

  it("under netlify dev honours only loopback hosts", () => {
    expect(apiUrlFromEnv({ GITHUB_API_URL: "http://127.0.0.1:4010", NETLIFY_DEV: "true" })).toBe("http://127.0.0.1:4010");
    expect(apiUrlFromEnv({ GITHUB_API_URL: "http://localhost:9/", NETLIFY_DEV: "true" })).toBe("http://localhost:9");
    expect(apiUrlFromEnv({ GITHUB_API_URL: "http://[::1]:9", NETLIFY_DEV: "true" })).toBe("http://[::1]:9");
    for (const bad of ["http://evil.example.com", "https://127.0.0.1.evil.example", "http://user:pw@127.0.0.1:9", "ftp://127.0.0.1", "http://10.0.0.1", "not a url"]) {
      expect(apiUrlFromEnv({ GITHUB_API_URL: bad, NETLIFY_DEV: "true" }), bad).toBe(DEFAULT_GITHUB_API_URL);
    }
  });
});

describe("transport and error paths", () => {
  it("pins redirect: 'error' on every call, so a redirect never carries the token elsewhere", async () => {
    await commit(cfg, { files: [{ path: "src/a.ts", action: "create", content: "a" }], agent: "qa-engineer", summary: "a", proposalId: "p_r1" });
    expect([...gh.redirectModes]).toEqual(["error"]);
    gh.redirectAll = true;
    await expect(getBranchHead(createGitHubClient(cfg, gh.fetch), "main")).rejects.toMatchObject({ code: "github_unavailable" });
  });

  it("maps a network failure, a 404 ref and a 5xx to generic errors", async () => {
    const client = createGitHubClient(cfg, gh.fetch);
    gh.networkDown = true;
    await expect(getBranchHead(client, "main")).rejects.toMatchObject({ code: "github_unavailable", status: 502 });
    gh.networkDown = false;
    gh.failNext = { method: "GET", status: 404, body: { message: "Not Found" } };
    await expect(getBranchHead(client, "main")).rejects.toMatchObject({ code: "github_not_found" });
    gh.failNext = { method: "GET", status: 503, body: { message: "upstream detail" } };
    const err = await getBranchHead(client, "main").catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "github_unavailable" });
    expect(String((err as Error).message)).not.toContain("upstream detail");
  });

  it("accepts only 40-hex SHAs from GitHub", async () => {
    gh.refShaOverride = "a".repeat(64);
    await expect(getBranchHead(createGitHubClient(cfg, gh.fetch), "main")).rejects.toMatchObject({ code: "github_unavailable" });
    gh.refShaOverride = "ABC";
    await expect(getBranchHead(createGitHubClient(cfg, gh.fetch), "main")).rejects.toBeInstanceOf(GitHubError);
  });

  it("returns null (not text) for binary files and says what a path is", async () => {
    const client = createGitHubClient(cfg, gh.fetch);
    expect(await readTextFile(client, "public/icon.png", "main")).toBeNull();
    expect(await readRepoFile(client, "public/icon.png", "main")).toEqual({ kind: "binary" });
    expect(await readRepoFile(client, "src/lib", "main")).toEqual({ kind: "not_a_file" });
    expect(await readRepoFile(client, "src/nope.ts", "main")).toEqual({ kind: "missing" });
    gh.push({ "src/nul.ts": "a\u0000b" });
    expect(await readRepoFile(client, "src/nul.ts", "main")).toEqual({ kind: "binary" });
  });

  it("runs beforeCommit after the checks and writes nothing when it throws", async () => {
    const before = gh.head.sha;
    let seen = "";
    const err = await commit(cfg, {
      files: [{ path: "src/a.ts", action: "create", content: "a" }], agent: "qa-engineer", summary: "a", proposalId: "p_b1",
      beforeCommit: async (head) => { seen = head; throw new Error("lost ownership"); },
    }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(Error);
    expect(seen).toBe(before);
    expect(gh.head.sha).toBe(before);
    expect(gh.calls.some((c) => c.startsWith("POST") || c.startsWith("PATCH"))).toBe(false);
  });
});
