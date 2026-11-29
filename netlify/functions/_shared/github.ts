// GitHub REST for the Approve step (server only). Atomic multi-file commit with the Git Data API:
//   GET ref → (idempotency check) → per-file base blob check at that head → GET commit → POST tree
//   → POST commit → PATCH ref (force: false).
// Docs: knowledge/agent-console-engineer/docs/github-*.md, skills github-rest-commits + approval-pipeline.
//
// This module is NOT the allow-list. Callers must run the allow-list and content checks (allowlist.ts)
// again at approve time before calling commitFiles. Here we only refuse paths that could change the
// meaning of an API URL. Returns only { sha, url } or a conflict reason; never raw GitHub responses.
import { z } from "zod";

export const GITHUB_API_VERSION = "2026-03-10";
export const DEFAULT_GITHUB_API_URL = "https://api.github.com";
const GITHUB_WEB_URL = "https://github.com";
const REQUEST_TIMEOUT_MS = 8_000;
const MAX_FILES = 10;
const MAX_FILE_BYTES = 200 * 1024;
const MAX_READ_BYTES = 1024 * 1024;

export type GitHubConfig = { token: string; owner: string; repo: string; branch: string; apiUrl: string };

export type GitHubErrorCode = "github_config" | "github_auth" | "github_not_found" | "github_rejected" | "github_unavailable";

/** Generic, browser-safe errors. `status` is the HTTP status our function should answer with. */
export class GitHubError extends Error {
  constructor(
    readonly code: GitHubErrorCode,
    readonly status: number,
    /** For function logs only: method, endpoint template and upstream status. No bodies, no token. */
    readonly logDetail: string,
  ) {
    super(
      code === "github_config"
        ? "Committing isn't set up on this site."
        : code === "github_auth"
          ? "The site can't reach the repository right now. The access token may need renewing."
          : "GitHub couldn't complete the commit. Nothing was changed. Please try again.",
    );
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Read config from env. Never includes values in errors.
 * GITHUB_API_URL (test-only, D8 follow-up) is honoured ONLY under `netlify dev` (NETLIFY_DEV=true) and only
 * for a loopback host; anywhere else it is ignored and the API base stays https://api.github.com.
 */
export function githubConfigFromEnv(env: Record<string, string | undefined> = process.env): GitHubConfig {
  const token = env.GITHUB_TOKEN?.trim() ?? "";
  const full = env.GITHUB_REPO?.trim() ?? "";
  const branch = env.GITHUB_BRANCH?.trim() || "main";
  const m = /^([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})$/.exec(full);
  if (!token) throw new GitHubError("github_config", 503, "GITHUB_TOKEN missing");
  if (!m || !m[1] || !m[2]) throw new GitHubError("github_config", 503, "GITHUB_REPO missing or malformed");
  if (!/^[A-Za-z0-9._/-]{1,100}$/.test(branch) || branch.includes("..") || branch.startsWith("/") || branch.endsWith("/")) {
    throw new GitHubError("github_config", 503, "GITHUB_BRANCH malformed");
  }
  return { token, owner: m[1], repo: m[2], branch, apiUrl: apiUrlFromEnv(env) };
}

/** The API base: fixed, except a loopback override under netlify dev (tests). */
export function apiUrlFromEnv(env: Record<string, string | undefined>): string {
  const raw = env.GITHUB_API_URL?.trim();
  if (!raw || env.NETLIFY_DEV !== "true") return DEFAULT_GITHUB_API_URL;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return DEFAULT_GITHUB_API_URL;
  }
  const ok = (url.protocol === "http:" || url.protocol === "https:") && LOOPBACK_HOSTS.has(url.hostname) && !url.username && !url.password && !url.search && !url.hash;
  return ok ? `${url.origin}${url.pathname.replace(/\/+$/, "")}` : DEFAULT_GITHUB_API_URL;
}

// ---------- low-level client ----------
type Fetch = typeof fetch;
type GhResult = { status: number; json: unknown; retryAfter: string | null };

export function createGitHubClient(cfg: GitHubConfig, fetchImpl: Fetch = fetch) {
  const base = `${cfg.apiUrl}/repos/${encodeURIComponent(cfg.owner)}/${encodeURIComponent(cfg.repo)}`;
  return async function gh(method: "GET" | "POST" | "PATCH", path: string, label: string, body?: unknown): Promise<GhResult> {
    let res: Response;
    try {
      res = await fetchImpl(`${base}${path}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${cfg.token}`,
          "X-GitHub-Api-Version": GITHUB_API_VERSION,
          "User-Agent": "PocketBartender/1.0",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        redirect: "error",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch {
      throw new GitHubError("github_unavailable", 502, `${method} ${label}: network error or timeout`);
    }
    let json: unknown = null;
    if (res.status !== 204) {
      try {
        json = await res.json();
      } catch {
        json = null;
      }
    }
    return { status: res.status, json, retryAfter: res.headers.get("retry-after") };
  };
}
export type GitHubClient = ReturnType<typeof createGitHubClient>;

function fail(method: string, label: string, r: GhResult): never {
  const detail = `${method} ${label}: HTTP ${r.status}`;
  if (r.status === 401 || r.status === 403) throw new GitHubError("github_auth", 502, detail);
  if (r.status === 404) throw new GitHubError("github_not_found", 502, detail);
  if (r.status === 422 || r.status === 409) throw new GitHubError("github_rejected", 502, detail);
  throw new GitHubError("github_unavailable", 502, detail);
}

function shape<T>(schema: z.ZodType<T>, r: GhResult, method: string, label: string): T {
  const parsed = schema.safeParse(r.json);
  if (!parsed.success) throw new GitHubError("github_unavailable", 502, `${method} ${label}: unexpected response shape`);
  return parsed.data;
}

/** Git object SHAs: exactly 40 lowercase hex characters (SHA-1 repositories). */
const Sha = z.string().regex(/^[0-9a-f]{40}$/);
export function isCommitSha(v: unknown): v is string {
  return Sha.safeParse(v).success;
}
const RefResponse = z.object({ object: z.object({ sha: Sha }) });
const CommitResponse = z.object({ sha: Sha, tree: z.object({ sha: Sha }) });
const ShaResponse = z.object({ sha: Sha });
const ContentResponse = z.object({
  type: z.string(),
  sha: Sha,
  size: z.number().int().nonnegative(),
  encoding: z.string().optional(),
  content: z.string().optional(),
});
const CommitList = z.array(z.object({ sha: Sha, commit: z.object({ message: z.string() }) }));

// ---------- paths ----------
/** Minimal path sanity for building API URLs. The real write policy is allowlist.ts (run before this). */
export function isSafeRepoPath(p: unknown): p is string {
  return (
    typeof p === "string" &&
    p.length > 0 &&
    p.length <= 200 &&
    !p.startsWith("/") &&
    !p.endsWith("/") &&
    // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
    !/[\u0000-\u001f\u007f\\%?#]/.test(p) &&
    p.split("/").every((seg) => seg !== "" && seg !== "." && seg !== "..")
  );
}

function encodePath(p: string): string {
  return p.split("/").map(encodeURIComponent).join("/");
}

// ---------- reads ----------
export async function getBranchHead(gh: GitHubClient, branch: string): Promise<string> {
  const r = await gh("GET", `/git/ref/heads/${encodePath(branch)}`, "GET ref");
  if (r.status !== 200) fail("GET", "ref", r);
  return shape(RefResponse, r, "GET", "ref").object.sha;
}

/** Blob SHA of `path` at `ref`, or null if it doesn't exist. Directories and symlinks count as conflicts upstream. */
export async function getBlobSha(gh: GitHubClient, path: string, ref: string): Promise<{ sha: string; type: string } | null> {
  if (!isSafeRepoPath(path)) throw new GitHubError("github_rejected", 400, "unsafe path");
  const r = await gh("GET", `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, "GET contents");
  if (r.status === 404) return null;
  if (r.status !== 200) fail("GET", "contents", r);
  if (Array.isArray(r.json)) return { sha: "", type: "dir" };
  const c = shape(ContentResponse, r, "GET", "contents");
  return { sha: c.sha, type: c.type };
}

export type RepoFile =
  | { kind: "text"; sha: string; text: string }
  | { kind: "missing" }
  | { kind: "not_a_file" }
  | { kind: "too_large" }
  | { kind: "binary" };

/** Read one file at `ref` and say what it is. Only UTF-8 text ≤ 1 MB comes back as text. */
export async function readRepoFile(gh: GitHubClient, path: string, ref: string): Promise<RepoFile> {
  if (!isSafeRepoPath(path)) throw new GitHubError("github_rejected", 400, "unsafe path");
  const r = await gh("GET", `/contents/${encodePath(path)}?ref=${encodeURIComponent(ref)}`, "GET contents");
  if (r.status === 404) return { kind: "missing" };
  if (r.status !== 200) fail("GET", "contents", r);
  if (Array.isArray(r.json)) return { kind: "not_a_file" };
  const c = shape(ContentResponse, r, "GET", "contents");
  if (c.type !== "file") return { kind: "not_a_file" };
  if (c.size > MAX_READ_BYTES || c.encoding !== "base64" || c.content === undefined) return { kind: "too_large" };
  const bytes = Buffer.from(c.content, "base64");
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return { kind: "binary" };
  }
  if (text.includes("\u0000")) return { kind: "binary" };
  return { kind: "text", sha: c.sha, text };
}

/** Read a UTF-8 text file (≤ 1 MB) at `ref`. Null if missing, not a file, too large or binary. */
export async function readTextFile(gh: GitHubClient, path: string, ref: string): Promise<{ sha: string; text: string } | null> {
  const f = await readRepoFile(gh, path, ref);
  return f.kind === "text" ? { sha: f.sha, text: f.text } : null;
}

// ---------- commit ----------
export type FileChange = { path: string; action: "create" | "update" | "delete"; content?: string; baseBlobSha?: string };

export type CommitInput = {
  files: FileChange[];
  agent: string;
  summary: string;
  /** Proposal id; doubles as the idempotency key (written as the `Proposal:` trailer). */
  proposalId: string;
  /**
   * Called with the head SHA after the idempotency and base-SHA checks, right before anything is written.
   * The approve pipeline records it (write-ahead) and throws if it lost ownership of the proposal: then
   * nothing is committed.
   */
  beforeCommit?: (headSha: string) => Promise<void>;
};

export type CommitResult =
  | { status: "committed"; sha: string; url: string; alreadyCommitted: boolean }
  | { status: "conflict"; reason: string; path?: string };

const PROPOSAL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

/** `[agent:<id>] <summary>` + blank line + `Proposal: <id>` + `Approved-by: console`. Summary is one cleaned line. */
export function buildCommitMessage(agent: string, summary: string, proposalId: string): string {
  if (!/^[a-z0-9-]{1,64}$/.test(agent)) throw new GitHubError("github_rejected", 400, "bad agent id");
  if (!PROPOSAL_ID_RE.test(proposalId)) throw new GitHubError("github_rejected", 400, "bad proposal id");
  // eslint-disable-next-line no-control-regex -- strip control characters from the summary
  const line = summary.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Agent change";
  return `[agent:${agent}] ${line}\n\nProposal: ${proposalId}\nApproved-by: console`;
}

function proposalTrailer(message: string): string | null {
  return /^Proposal: ([A-Za-z0-9_-]{1,64})$/m.exec(message)?.[1] ?? null;
}

function validateFiles(files: FileChange[]): void {
  if (!Array.isArray(files) || files.length === 0 || files.length > MAX_FILES) throw new GitHubError("github_rejected", 400, "file count");
  const seen = new Set<string>();
  for (const f of files) {
    if (!isSafeRepoPath(f.path)) throw new GitHubError("github_rejected", 400, "unsafe path");
    if (seen.has(f.path)) throw new GitHubError("github_rejected", 400, "duplicate path");
    seen.add(f.path);
    if (f.action === "create" || f.action === "update") {
      if (typeof f.content !== "string" || Buffer.byteLength(f.content, "utf8") > MAX_FILE_BYTES) {
        throw new GitHubError("github_rejected", 400, "missing or oversized content");
      }
    }
    if ((f.action === "update" || f.action === "delete") && !(typeof f.baseBlobSha === "string" && Sha.safeParse(f.baseBlobSha).success)) {
      throw new GitHubError("github_rejected", 400, "update/delete without baseBlobSha");
    }
  }
}

/**
 * Commit all files in ONE commit on the configured branch, or report a conflict without writing.
 * Idempotent per proposalId: if a recent commit on the branch already carries `Proposal: <id>`,
 * returns it (`alreadyCommitted: true`) instead of committing again.
 */
export async function commitFiles(cfg: GitHubConfig, input: CommitInput, fetchImpl: Fetch = fetch): Promise<CommitResult> {
  validateFiles(input.files);
  const message = buildCommitMessage(input.agent, input.summary, input.proposalId);
  const gh = createGitHubClient(cfg, fetchImpl);
  const url = (sha: string) => `${GITHUB_WEB_URL}/${cfg.owner}/${cfg.repo}/commit/${sha}`;

  // 1. Head of the branch.
  const headSha = await getBranchHead(gh, cfg.branch);

  // 2. Idempotency: a retry after a lost response must not commit twice.
  const recent = await gh("GET", `/commits?sha=${encodeURIComponent(cfg.branch)}&per_page=30`, "GET commits");
  if (recent.status !== 200) fail("GET", "commits", recent);
  const prior = shape(CommitList, recent, "GET", "commits").find((c) => proposalTrailer(c.commit.message) === input.proposalId);
  if (prior) return { status: "committed", sha: prior.sha, url: url(prior.sha), alreadyCommitted: true };

  // 3. Base-SHA conflict check against this exact head.
  for (const f of input.files) {
    const cur = await getBlobSha(gh, f.path, headSha);
    if (f.action === "create") {
      if (cur) return { status: "conflict", reason: `${f.path} already exists on ${cfg.branch}`, path: f.path };
    } else if (!cur || cur.type !== "file" || cur.sha !== f.baseBlobSha) {
      return { status: "conflict", reason: `${f.path} changed since the proposal`, path: f.path };
    }
  }

  if (input.beforeCommit) await input.beforeCommit(headSha);

  // 4. Tree on top of the head's tree.
  const head = await gh("GET", `/git/commits/${headSha}`, "GET commit");
  if (head.status !== 200) fail("GET", "commit", head);
  const baseTree = shape(CommitResponse, head, "GET", "commit").tree.sha;
  const tree = await gh("POST", "/git/trees", "POST tree", {
    base_tree: baseTree,
    tree: input.files.map((f) =>
      f.action === "delete"
        ? { path: f.path, mode: "100644", type: "blob", sha: null }
        : { path: f.path, mode: "100644", type: "blob", content: f.content },
    ),
  });
  if (tree.status !== 201) fail("POST", "tree", tree);
  const treeSha = shape(ShaResponse, tree, "POST", "tree").sha;

  // 5. Commit with the head as its only parent.
  const commit = await gh("POST", "/git/commits", "POST commit", { message, tree: treeSha, parents: [headSha] });
  if (commit.status !== 201) fail("POST", "commit", commit);
  const commitSha = shape(ShaResponse, commit, "POST", "commit").sha;

  // 6. Fast-forward only. 422 = the branch moved since step 1.
  const update = await gh("PATCH", `/git/refs/heads/${encodePath(cfg.branch)}`, "PATCH ref", { sha: commitSha, force: false });
  if (update.status === 422) return { status: "conflict", reason: `${cfg.branch} moved while committing` };
  if (update.status !== 200) fail("PATCH", "ref", update);
  return { status: "committed", sha: commitSha, url: url(commitSha), alreadyCommitted: false };
}
