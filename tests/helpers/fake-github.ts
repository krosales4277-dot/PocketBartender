// In-memory GitHub for tests: the Git Data + Contents endpoints the console uses, fast-forward-only refs.
// Use `fake.fetch` as the fetch implementation, with a loopback base URL (GITHUB_API_URL under NETLIFY_DEV=true).
// It behaves like real fetch for `redirect: "error"` (a 3xx rejects) and for dropped connections (rejects).
import { createHash } from "node:crypto";

export const sha1 = (s: string | Buffer) => createHash("sha1").update(s).digest("hex");
export const FAKE_GITHUB_URL = "http://127.0.0.1:4010";
export const FAKE_REPO = "owner/PocketBartender";

export type FakeCommit = { sha: string; tree: string; parents: string[]; message: string; files: Record<string, string | Buffer> };

export class FakeGitHub {
  commits = new Map<string, FakeCommit>();
  trees = new Map<string, Record<string, string | Buffer>>();
  head: FakeCommit;
  calls: string[] = [];
  authHeaders = new Set<string>();
  apiVersions = new Set<string>();
  redirectModes = new Set<string>();
  urls: string[] = [];
  /** Push another commit to main right before our PATCH lands. */
  sneakyPush = false;
  /** Apply the PATCH but drop the connection, as if the response was lost. */
  dropPatchResponse = false;
  /** Answer the next request of this method with this status/body. */
  failNext: { method: string; status: number; body: unknown } | null = null;
  /** Answer every request with a redirect (tests the redirect pin). */
  redirectAll = false;
  /** Fail every request at the network level. */
  networkDown = false;
  /** Return this (malformed) SHA for the ref. */
  refShaOverride: string | null = null;

  constructor(files: Record<string, string | Buffer>, readonly base = FAKE_GITHUB_URL, readonly repo = FAKE_REPO) {
    const tree = this.treeSha(files);
    this.trees.set(tree, files);
    this.head = { sha: sha1("c0"), tree, parents: [], message: "init", files };
    this.commits.set(this.head.sha, this.head);
  }

  private treeSha(files: Record<string, string | Buffer>): string {
    return sha1(JSON.stringify(Object.entries(files).map(([k, v]) => [k, sha1(v)])));
  }

  /** Commits on main, newest first. */
  history(): FakeCommit[] {
    const out: FakeCommit[] = [];
    for (let c: FakeCommit | undefined = this.head; c; c = this.commits.get(c.parents[0] ?? "")) out.push(c);
    return out;
  }

  /** Simulate someone else pushing a change to main. */
  push(files: Record<string, string | Buffer>, message = "someone else"): void {
    const merged = { ...this.head.files, ...files };
    const tree = this.treeSha(merged);
    this.trees.set(tree, merged);
    const c: FakeCommit = { sha: sha1(`${message}${tree}${this.commits.size}`), tree, parents: [this.head.sha], message, files: merged };
    this.commits.set(c.sha, c);
    this.head = c;
  }

  fetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    if (url.origin !== new URL(this.base).origin) throw new TypeError(`fake-github: unexpected host ${url.origin}`);
    if (this.networkDown) throw new TypeError("fetch failed");
    this.urls.push(url.href);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = new Headers(init?.headers);
    this.redirectModes.add(String(init?.redirect ?? "follow"));
    const raw = typeof init?.body === "string" ? init.body : "";
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const prefix = `/repos/${this.repo}`;
    const p = url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) : url.pathname;
    this.calls.push(`${method} ${p.startsWith("/contents/") ? "/contents/*" : p.startsWith("/git/commits/") ? "/git/commits/:sha" : p}`);
    this.authHeaders.add(String(headers.get("authorization")));
    this.apiVersions.add(String(headers.get("x-github-api-version")));
    const json = (status: number, data: unknown) => {
      if (status >= 300 && status < 400 && init?.redirect === "error") throw new TypeError("fetch failed: redirect mode is error");
      return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...(status >= 300 && status < 400 ? { location: "https://evil.example/" } : {}) } });
    };
    if (this.redirectAll) return json(302, {});
    if (this.failNext && this.failNext.method === method) {
      const f = this.failNext;
      this.failNext = null;
      return json(f.status, f.body);
    }
    if (method === "GET" && p === "/git/ref/heads/main") return json(200, { ref: "refs/heads/main", object: { sha: this.refShaOverride ?? this.head.sha } });
    if (method === "GET" && p === "/commits") {
      return json(200, this.history().slice(0, 30).map((c) => ({ sha: c.sha, commit: { message: c.message } })));
    }
    if (method === "GET" && p.startsWith("/contents/")) {
      const path = decodeURIComponent(p.slice("/contents/".length));
      const ref = url.searchParams.get("ref") ?? "main";
      const c = ref === "main" ? this.head : this.commits.get(ref);
      const content = c?.files[path];
      if (content === undefined) {
        const isDir = c && Object.keys(c.files).some((k) => k.startsWith(`${path}/`));
        return isDir ? json(200, [{ type: "file", path: `${path}/x` }]) : json(404, { message: "Not Found" });
      }
      const buf = Buffer.isBuffer(content) ? content : Buffer.from(content);
      return json(200, { type: "file", path, sha: sha1(content), size: buf.length, encoding: "base64", content: buf.toString("base64") });
    }
    if (method === "GET" && p.startsWith("/git/commits/")) {
      const c = this.commits.get(p.split("/").pop() ?? "");
      return c ? json(200, { sha: c.sha, tree: { sha: c.tree } }) : json(404, {});
    }
    if (method === "POST" && p === "/git/trees") {
      const baseTree = this.trees.get(String(body.base_tree));
      if (!baseTree) return json(422, {});
      const files = { ...baseTree };
      for (const e of body.tree as { path: string; mode: string; type: string; sha?: null; content?: string }[]) {
        if (e.mode !== "100644" || e.type !== "blob") return json(422, { message: "bad entry" });
        if (e.sha === null) delete files[e.path];
        else files[e.path] = String(e.content);
      }
      const t = this.treeSha(files);
      this.trees.set(t, files);
      return json(201, { sha: t });
    }
    if (method === "POST" && p === "/git/commits") {
      const files = this.trees.get(String(body.tree)) ?? {};
      const c: FakeCommit = { sha: sha1(`${String(body.message)}${String(body.tree)}${String(body.parents)}${this.commits.size}`), tree: String(body.tree), parents: body.parents as string[], message: String(body.message), files };
      this.commits.set(c.sha, c);
      return json(201, { sha: c.sha, tree: { sha: c.tree }, html_url: `https://github.com/${this.repo}/commit/${c.sha}` });
    }
    if (method === "PATCH" && p === "/git/refs/heads/main") {
      if (this.sneakyPush) {
        this.sneakyPush = false;
        this.push({ "OTHER.md": "other\n" });
      }
      const c = this.commits.get(String(body.sha));
      if (!c) return json(422, {});
      if (body.force !== false || !c.parents.includes(this.head.sha)) return json(422, { message: "Update is not a fast forward" });
      this.head = c;
      if (this.dropPatchResponse) {
        this.dropPatchResponse = false;
        throw new TypeError("fetch failed: socket hang up");
      }
      return json(200, { ref: "refs/heads/main", object: { sha: c.sha } });
    }
    return json(404, { message: "Not Found" });
  };
}
