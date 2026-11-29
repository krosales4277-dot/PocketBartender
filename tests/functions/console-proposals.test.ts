// /api/console/proposals[/:id[/approve|/reject]]: kill switch, guards per route, diff detail, and the
// propose → approve → exactly one commit flow against FakeGitHub (loopback GITHUB_API_URL) and fake Blobs.
import { beforeEach, describe, expect, it } from "vitest";
import { handle, type ProposalsDeps } from "../../netlify/functions/console-proposals.mts";
import { resetJwksCache } from "../../netlify/functions/_shared/auth";
import { createGitHubClient, githubConfigFromEnv, readRepoFile } from "../../netlify/functions/_shared/github";
import { proposeChange, type StoredProposal } from "../../netlify/functions/_shared/proposals";
import { DecisionResponse, ProposalResponse, ProposalsResponse } from "../../src/shared/contracts/console";
import { FakeBlobStore } from "../helpers/fake-blobs";
import { FAKE_GITHUB_URL, FakeGitHub } from "../helpers/fake-github";
import { SITE, consoleHeaders, createFakeSupabase } from "../helpers/fake-supabase";

const supa = createFakeSupabase();
const ENV = {
  CONSOLE_ENABLED: "true",
  CONSOLE_APPROVE_ENABLED: "true",
  GITHUB_TOKEN: "test-gh-not-real",
  GITHUB_REPO: "owner/PocketBartender",
  GITHUB_API_URL: FAKE_GITHUB_URL,
  NETLIFY_DEV: "true",
  ...supa.env,
};

let store: FakeBlobStore;
let gh: FakeGitHub;
beforeEach(() => {
  resetJwksCache();
  store = new FakeBlobStore();
  gh = new FakeGitHub({ "src/lib/bar-notes.ts": "old\n" });
});

const deps = (env: Record<string, string | undefined> = ENV): ProposalsDeps => ({
  env,
  auth: { env: supa.env, deps: { fetch: supa.fetch } },
  store: () => store,
  githubFetch: gh.fetch,
  now: () => new Date(),
  log: () => undefined,
});

async function seed(files: unknown[] = [{ path: "src/lib/bar-notes.ts", action: "update", content: "new\n" }]): Promise<string> {
  const cfg = githubConfigFromEnv(ENV);
  const client = createGitHubClient(cfg, gh.fetch);
  const r = await proposeChange({ summary: "Improve matching", files }, {
    store, sub: "11111111-2222-4333-8444-555555555555", agent: "mobile-pwa-expert", head: gh.head.sha,
    readBase: (p) => readRepoFile(client, p, gh.head.sha), countProposal: async () => undefined,
  });
  if (!r.ok) throw new Error(r.reasons.join("; "));
  return r.id;
}

const get = (p: string, token: string | null) => new Request(`${SITE}${p}`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
const post = (p: string, token: string | null, extra: Record<string, string> = {}) =>
  new Request(`${SITE}${p}`, { method: "POST", headers: consoleHeaders(token, extra), body: "{}" });
const fresh = () => supa.token({ role: "super_admin", signedInAgoS: 60 }).token;
const code = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe("gates", () => {
  it("is switched off unless CONSOLE_ENABLED=true, for every route, before auth, GitHub or Blobs", async () => {
    const id = await seed();
    const writes = store.writes.length;
    const calls = gh.calls.length;
    for (const req of [get("/api/console/proposals", fresh()), get(`/api/console/proposals/${id}`, fresh()), post(`/api/console/proposals/${id}/approve`, fresh()), post(`/api/console/proposals/${id}/reject`, fresh())]) {
      const res = await handle(req, deps({ ...ENV, CONSOLE_ENABLED: "false" }));
      expect(res.status).toBe(502);
      expect(res.headers.get("x-pb-console-state")).toBe("disabled");
    }
    expect(store.writes.length).toBe(writes);
    expect(gh.calls.length).toBe(calls);
    expect((store.peek(id) as StoredProposal).status).toBe("pending");
  });

  it("Approve needs its own switch: CONSOLE_APPROVE_ENABLED unset or not exactly \"true\" → disabled before auth, Blobs or GitHub", async () => {
    const id = await seed();
    const writes = store.writes.length;
    const calls = gh.calls.length;
    for (const value of [undefined, "", "false", "TRUE", "true "]) {
      store.reads = [];
      const env = { ...ENV, CONSOLE_APPROVE_ENABLED: value };
      let authCalls = 0;
      const d = { ...deps(env), auth: { env: supa.env, deps: { fetch: (async (...a: Parameters<typeof fetch>) => { authCalls++; return supa.fetch(...a); }) as typeof fetch } } };
      const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), d);
      expect(res.status).toBe(502);
      expect(res.headers.get("x-pb-console-state")).toBe("approve-disabled");
      expect(await code(res)).toBe("upstream_unavailable");
      expect(store.reads).toEqual([]);
      expect(authCalls).toBe(0);
    }
    expect(store.writes.length).toBe(writes);
    expect(gh.calls.length).toBe(calls);
    expect((store.peek(id) as StoredProposal).status).toBe("pending");
    // Reject and reads still work with the approve switch off.
    const off = deps({ ...ENV, CONSOLE_APPROVE_ENABLED: undefined });
    expect((await handle(get(`/api/console/proposals/${id}`, fresh()), off)).status).toBe(200);
    expect((await handle(post(`/api/console/proposals/${id}/reject`, fresh()), off)).status).toBe(200);
  });

  it("401 without a token, 403 for a user, on reads and writes", async () => {
    const id = await seed();
    expect((await handle(get("/api/console/proposals", null), deps())).status).toBe(401);
    const user = supa.token({ role: "user" }).token;
    expect((await handle(get(`/api/console/proposals/${id}`, user), deps())).status).toBe(403);
    expect((await handle(post(`/api/console/proposals/${id}/approve`, user), deps())).status).toBe(403);
    expect((await handle(post(`/api/console/proposals/${id}/reject`, user), deps())).status).toBe(403);
  });

  it("Approve needs a sign-in in the last 5 minutes (401 reauth_required) and the request checks (403)", async () => {
    const id = await seed();
    const old = supa.token({ role: "super_admin", signedInAgoS: 600 }).token;
    const res = await handle(post(`/api/console/proposals/${id}/approve`, old), deps());
    expect([res.status, await code(res)]).toEqual([401, "reauth_required"]);
    const csrf = await handle(post(`/api/console/proposals/${id}/approve`, fresh(), { origin: "https://evil.example" }), deps());
    expect([csrf.status, await code(csrf)]).toEqual([403, "csrf_failed"]);
    expect(gh.calls.filter((c) => !c.startsWith("GET"))).toEqual([]);
  });

  it("404 for unknown ids and unknown routes", async () => {
    expect((await handle(get("/api/console/proposals/p-20261129-000000000000", fresh()), deps())).status).toBe(404);
    expect((await handle(get("/api/console/proposals/a:b", fresh()), deps())).status).toBe(404);
    expect((await handle(post("/api/console/proposals/x/merge", fresh()), deps())).status).toBe(404);
  });
});

describe("read", () => {
  it("lists proposals and returns the detail with base content for the diff", async () => {
    const id = await seed([{ path: "src/lib/bar-notes.ts", action: "update", content: "new\n" }, { path: "src/lib/b.ts", action: "create", content: "b\n" }]);
    const list = ProposalsResponse.parse(await (await handle(get("/api/console/proposals", fresh()), deps())).json());
    expect(list.proposals.map((p) => p.id)).toEqual([id]);
    const res = await handle(get(`/api/console/proposals/${id}`, fresh()), deps());
    expect(res.headers.get("cache-control")).toBe("no-store");
    const detail = ProposalResponse.parse(await res.json()).proposal;
    expect(detail.files).toEqual([
      { path: "src/lib/bar-notes.ts", action: "update", content: "new\n", baseContent: "old\n" },
      { path: "src/lib/b.ts", action: "create", content: "b\n", baseContent: null },
    ]);
    expect(detail).toMatchObject({ status: "pending", commitSha: null, flags: [] });
  });
});

describe("approve and reject", () => {
  it("propose → approve → exactly one commit; a second approve returns the same SHA", async () => {
    const id = await seed();
    const before = gh.history().length;
    const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps());
    expect(res.status).toBe(200);
    const body = DecisionResponse.parse(await res.json());
    expect(body.proposal).toMatchObject({ id, status: "committed", commitSha: gh.head.sha });
    expect(body.proposal.commitUrl).toBe(`https://github.com/owner/PocketBartender/commit/${gh.head.sha}`);
    expect(gh.history().length).toBe(before + 1);
    expect(gh.head.message).toBe(`[agent:mobile-pwa-expert] Improve matching\n\nProposal: ${id}\nApproved-by: console`);

    const again = DecisionResponse.parse(await (await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps())).json());
    expect(again.proposal.commitSha).toBe(body.proposal.commitSha);
    expect(gh.history().length).toBe(before + 1);
  });

  it("two concurrent approves make one commit", async () => {
    const id = await seed();
    const before = gh.history().length;
    const [a, b] = await Promise.all([handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps()), handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps())]);
    expect([a.status, b.status].sort()).toEqual(expect.arrayContaining([200]));
    for (const s of [a.status, b.status]) expect([200, 409]).toContain(s);
    expect(gh.history().length).toBe(before + 1);
  });

  it("409 conflict when main moved under the file; nothing is committed", async () => {
    const id = await seed();
    gh.push({ "src/lib/bar-notes.ts": "theirs\n" });
    const head = gh.head.sha;
    const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps());
    expect([res.status, await code(res)]).toEqual([409, "conflict"]);
    expect(gh.head.sha).toBe(head);
  });

  it("422 when the stored record was tampered with (approve-time recheck), with the reason in flags", async () => {
    const id = await seed();
    const rec = store.peek<StoredProposal>(id) as StoredProposal;
    store.put(id, { ...rec, files: [{ ...rec.files[0], path: "netlify.toml" }] });
    const head = gh.head.sha;
    const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps());
    expect(res.status).toBe(422);
    const body = (await res.json()) as { error: { code: string; flags: string[] } };
    expect(body.error.code).toBe("path_denied");
    expect(body.error.flags[0]).toContain("netlify.toml");
    expect(gh.head.sha).toBe(head);
  });

  it("a missing GITHUB_TOKEN is a clear error and leaves the proposal pending", async () => {
    const id = await seed();
    const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps({ ...ENV, GITHUB_TOKEN: undefined }));
    expect(res.status).toBe(502);
    expect(((await res.json()) as { error: { message: string } }).error.message).toContain("isn't set up");
    expect((store.peek(id) as StoredProposal).status).toBe("pending");
  });

  it("reject: 200 rejected (twice), then approve answers 409 already_decided", async () => {
    const id = await seed();
    for (let i = 0; i < 2; i++) {
      const res = await handle(post(`/api/console/proposals/${id}/reject`, fresh()), deps());
      expect(DecisionResponse.parse(await res.json()).proposal).toMatchObject({ status: "rejected", commitSha: null });
    }
    const res = await handle(post(`/api/console/proposals/${id}/approve`, fresh()), deps());
    expect([res.status, await code(res)]).toEqual([409, "already_decided"]);
  });

  it("refuses a non-empty body", async () => {
    const id = await seed();
    const req = new Request(`${SITE}/api/console/proposals/${id}/approve`, { method: "POST", headers: consoleHeaders(fresh()), body: JSON.stringify({ force: true }) });
    const res = await handle(req, deps());
    expect([res.status, await code(res)]).toEqual([400, "bad_request"]);
  });
});
