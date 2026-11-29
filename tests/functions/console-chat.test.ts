// POST /api/console/chat: kill switch, auth and request checks, history limits, budgets, and the streamed
// tool loop with a fake Anthropic SSE transport, FakeGitHub on a loopback GITHUB_API_URL and fake Blobs.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { handle, type ChatDeps } from "../../netlify/functions/console-chat.mts";
import { resetJwksCache } from "../../netlify/functions/_shared/auth";
import { blobKeys } from "../../src/shared/contracts/blobs";
import { dayOf } from "../../src/shared/contracts/common";
import { parseSseFrame, type ChatEvent } from "../../src/shared/contracts/console";
import { createFakeAnthropic, type FakeTurn } from "../helpers/fake-anthropic";
import { FakeBlobStore } from "../helpers/fake-blobs";
import { FAKE_GITHUB_URL, FakeGitHub } from "../helpers/fake-github";
import { SITE, consoleHeaders, createFakeSupabase } from "../helpers/fake-supabase";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const supa = createFakeSupabase();
const AGENT = "agent-console-engineer";

let budgets: FakeBlobStore;
let proposals: FakeBlobStore;
let gh: FakeGitHub;
beforeEach(() => {
  resetJwksCache();
  budgets = new FakeBlobStore();
  proposals = new FakeBlobStore();
  gh = new FakeGitHub({ "src/lib/bar-notes.ts": "export const a = 1;\n" });
});

const ENV = {
  CONSOLE_ENABLED: "true",
  ANTHROPIC_API_KEY: "test-key-not-real",
  DAILY_TOKEN_BUDGET: "2000000",
  GITHUB_TOKEN: "test-gh-not-real",
  GITHUB_REPO: "owner/PocketBartender",
  GITHUB_API_URL: FAKE_GITHUB_URL,
  NETLIFY_DEV: "true",
  ...supa.env,
};

function setup(turns: FakeTurn[], env: Record<string, string | undefined> = ENV) {
  const anthropic = createFakeAnthropic(turns);
  const deps: ChatDeps = {
    env,
    auth: { env: supa.env, deps: { fetch: supa.fetch } },
    agents: { root: ROOT, warn: () => undefined },
    budgets: () => budgets,
    proposals: () => proposals,
    anthropicFetch: anthropic.fetch,
    githubFetch: gh.fetch,
    now: Date.now,
    log: () => undefined,
  };
  return { anthropic, deps };
}

const post = (body: unknown, token: string | null, extra: Record<string, string> = {}) =>
  new Request(`${SITE}/api/console/chat`, { method: "POST", headers: consoleHeaders(token, extra), body: JSON.stringify(body) });
const admin = () => supa.token({ role: "super_admin" });
const hello = { agent: AGENT, messages: [{ role: "user", content: "Hello" }] };

async function events(res: Response): Promise<ChatEvent[]> {
  return (await res.text()).split("\n\n").filter(Boolean).map((f) => parseSseFrame(f)).filter((e): e is ChatEvent => e !== null);
}
const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

describe("console-chat gates", () => {
  it("is switched off unless CONSOLE_ENABLED=true, before auth, Claude, GitHub or Blobs", async () => {
    const { anthropic, deps } = setup([], { ...ENV, CONSOLE_ENABLED: undefined });
    const before = supa.calls.jwks + supa.calls.rest;
    const res = await handle(post(hello, admin().token), deps);
    expect(res.status).toBe(502);
    expect(res.headers.get("x-pb-console-state")).toBe("disabled");
    expect(supa.calls.jwks + supa.calls.rest).toBe(before);
    expect(anthropic.requests).toHaveLength(0);
    expect(budgets.writes).toHaveLength(0);
  });

  it("401 / 403 / csrf_failed / auth_not_configured come back as JSON before any stream or paid call", async () => {
    const { anthropic, deps } = setup([]);
    expect((await handle(post(hello, null), deps)).status).toBe(401);
    const user = await handle(post(hello, supa.token({ role: "user" }).token), deps);
    expect([user.status, await errorCode(user)]).toEqual([403, "forbidden"]);
    const noHeader = await handle(new Request(`${SITE}/api/console/chat`, { method: "POST", headers: { origin: SITE, authorization: `Bearer ${admin().token}` }, body: "{}" }), deps);
    expect([noHeader.status, await errorCode(noHeader)]).toEqual([403, "csrf_failed"]);
    const cross = await handle(post(hello, admin().token, { "sec-fetch-site": "cross-site" }), deps);
    expect(cross.status).toBe(403);
    const nocfg = await handle(post(hello, admin().token), { ...deps, auth: { env: {}, deps: { fetch: supa.fetch } } });
    expect([nocfg.status, await errorCode(nocfg)]).toEqual([503, "auth_not_configured"]);
    expect(nocfg.headers.get("content-type")).toContain("application/json");
    expect(anthropic.requests).toHaveLength(0);
  });

  it("400 history_too_long over 40 messages or 32 KB, 400 bad_request for other shapes; never trimmed", async () => {
    const { anthropic, deps } = setup([]);
    const many = Array.from({ length: 41 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x" }));
    const r1 = await handle(post({ agent: AGENT, messages: many }, admin().token), deps);
    expect([r1.status, await errorCode(r1)]).toEqual([400, "history_too_long"]);
    const r2 = await handle(post({ agent: AGENT, messages: [{ role: "user", content: "x".repeat(33 * 1024) }] }, admin().token), deps);
    expect(await errorCode(r2)).toBe("history_too_long");
    const r3 = await handle(post({ ...hello, model: "claude-opus-4-1" }, admin().token), deps);
    expect([r3.status, await errorCode(r3)]).toEqual([400, "bad_request"]);
    const r4 = await handle(post({ agent: AGENT, messages: [{ role: "assistant", content: "x" }] }, admin().token), deps);
    expect(await errorCode(r4)).toBe("bad_request");
    expect(anthropic.requests).toHaveLength(0);
  });

  it("404 for an unknown agent", async () => {
    const { deps } = setup([]);
    const res = await handle(post({ agent: "no-such-agent", messages: [{ role: "user", content: "x" }] }, admin().token), deps);
    expect([res.status, await errorCode(res)]).toEqual([404, "not_found"]);
  });
});

describe("console-chat budgets and config", () => {
  it("503 budget_not_configured when DAILY_TOKEN_BUDGET is missing (fail closed, no Claude call)", async () => {
    const { anthropic, deps } = setup([], { ...ENV, DAILY_TOKEN_BUDGET: undefined });
    const res = await handle(post(hello, admin().token), deps);
    expect([res.status, await errorCode(res)]).toEqual([503, "budget_not_configured"]);
    expect(anthropic.requests).toHaveLength(0);
  });

  it("429 budget_exceeded with Retry-After when today's budget is used up", async () => {
    const { anthropic, deps } = setup([]);
    const day = dayOf(new Date());
    budgets.put(blobKeys.claudeTokens(day), { used: 1_999_000, day });
    const res = await handle(post(hello, admin().token), deps);
    expect([res.status, await errorCode(res)]).toEqual([429, "budget_exceeded"]);
    expect(Number(res.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(anthropic.requests).toHaveLength(0);
  });

  it("429 when this user's daily message count is used up", async () => {
    const { deps } = setup([]);
    const me = admin();
    const day = dayOf(new Date());
    budgets.put(blobKeys.consoleCount("messages", me.sub, day), { used: 200, day });
    const res = await handle(post(hello, me.token), deps);
    expect([res.status, await errorCode(res)]).toEqual([429, "budget_exceeded"]);
  });

  it("a missing ANTHROPIC_API_KEY is a clear error, not a crash", async () => {
    const { deps } = setup([], { ...ENV, ANTHROPIC_API_KEY: undefined });
    const res = await handle(post(hello, admin().token), deps);
    expect(res.status).toBe(502);
    const body = (await res.json()) as { error: { code: string; message: string } };
    expect(body.error).toMatchObject({ code: "upstream_unavailable", message: expect.stringContaining("isn't set up") as string });
  });
});

describe("console-chat stream", () => {
  it("streams start, text and done, sends the fixed model settings, and settles the budget", async () => {
    const { anthropic, deps } = setup([{ content: [{ type: "text", text: "Hi, I'm Theo." }], stop_reason: "end_turn", usage: { input_tokens: 1000, output_tokens: 20 } }]);
    const res = await handle(post(hello, admin().token), deps);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const ev = await events(res);
    expect(ev[0]).toEqual({ type: "start", version: 1 });
    expect(ev.filter((e) => e.type === "text").map((e) => (e.type === "text" ? e.text : "")).join("")).toBe("Hi, I'm Theo.");
    expect(ev.at(-1)).toEqual({ type: "done" });
    const body = anthropic.requests[0]?.body ?? {};
    expect(body).toMatchObject({ model: "claude-opus-5-5", max_tokens: 8000, output_config: { effort: "low" }, tool_choice: { type: "auto" }, fallbacks: "default" });
    const day = dayOf(new Date());
    expect(budgets.peek(blobKeys.claudeTokens(day))).toEqual({ used: 1020, day });
  });

  it("read_file reads allowed paths from main and refuses the rest; propose_change stores a pending proposal", async () => {
    const { anthropic, deps } = setup([
      { content: [
        { type: "tool_use", id: "t1", name: "read_file", input: { path: "src/lib/bar-notes.ts" } },
        { type: "tool_use", id: "t2", name: "read_file", input: { path: "netlify.toml" } },
      ], stop_reason: "tool_use" },
      { content: [{ type: "tool_use", id: "t3", name: "propose_change", input: { summary: "Bump a", files: [{ path: "src/lib/bar-notes.ts", action: "update", content: "export const a = 2;\n" }] } }], stop_reason: "tool_use" },
      { content: [{ type: "text", text: "Proposed." }], stop_reason: "end_turn" },
    ]);
    const ev = await events(await handle(post(hello, admin().token), deps));
    const results = (anthropic.requests[1]?.body.messages as { content: unknown }[]).at(-1)?.content as { tool_use_id: string; content: string; is_error?: boolean }[];
    expect(results[0]).toMatchObject({ tool_use_id: "t1", content: "export const a = 1;\n" });
    expect(results[1]).toMatchObject({ tool_use_id: "t2", is_error: true });
    const proposal = ev.find((e) => e.type === "proposal");
    expect(proposal).toMatchObject({ type: "proposal", proposalId: expect.stringMatching(/^p-\d{8}-[0-9a-f]{12}$/) as string });
    const id = proposal?.type === "proposal" ? proposal.proposalId : "";
    expect(proposals.peek(id)).toMatchObject({ status: "pending", agent: AGENT, files: [{ path: "src/lib/bar-notes.ts", action: "update" }] });
    expect(ev.filter((e) => e.type === "tool").map((e) => (e.type === "tool" ? `${e.name}:${e.status}` : ""))).toEqual([
      "read_file:running", "read_file:done", "read_file:running", "read_file:error", "propose_change:running", "propose_change:done",
    ]);
    expect(ev.at(-1)).toEqual({ type: "done" });
    expect(gh.calls.some((c) => c.startsWith("POST") || c.startsWith("PATCH"))).toBe(false); // chat never writes to GitHub
  });

  it("a denied proposal comes back to the model as an error and nothing is stored", async () => {
    const { anthropic, deps } = setup([
      { content: [{ type: "tool_use", id: "t1", name: "propose_change", input: { summary: "x", files: [{ path: ".github/workflows/x.yml", action: "create", content: "on: push" }] } }], stop_reason: "tool_use" },
      { content: [{ type: "text", text: "Refused." }], stop_reason: "end_turn" },
    ]);
    const ev = await events(await handle(post(hello, admin().token), deps));
    const results = (anthropic.requests[1]?.body.messages as { content: unknown }[]).at(-1)?.content as { is_error?: boolean; content: string }[];
    expect(results[0]).toMatchObject({ is_error: true, content: expect.stringContaining("Proposal refused") as string });
    expect(ev.some((e) => e.type === "proposal")).toBe(false);
    expect(proposals.writes).toEqual([]);
  });

  it("keeps partial text and ends with one error event on a mid-stream failure", async () => {
    const { deps } = setup([{ midStreamError: "overloaded_error", textBefore: "Partial answ" }]);
    const ev = await events(await handle(post(hello, admin().token), deps));
    expect(ev.map((e) => e.type)).toEqual(["start", "text", "error"]);
    expect(ev.at(-1)).toMatchObject({ error: { code: "upstream_busy" } });
  });

  it("keeps the full reservation in claude-tokens after message_start usage and then a mid-stream error", async () => {
    const { deps } = setup([{ midStreamError: "overloaded_error", textBefore: "Partial answ" }]);
    await events(await handle(post(hello, admin().token), deps));
    const day = dayOf(new Date());
    const key = blobKeys.claudeTokens(day);
    // One write = the reservation; no settle write brought it down to message_start's 101 tokens.
    expect(budgets.writes.filter((k) => k === key)).toHaveLength(1);
    expect(budgets.peek<{ used: number }>(key)?.used).toBeGreaterThanOrEqual(8000);
  });

  it("keeps the full reservation in claude-tokens when the deadline cuts the stream", async () => {
    const { deps } = setup([{ hang: true, textBefore: "Working" }]);
    let first = true;
    const t0 = Date.now();
    const now = () => {
      if (first) { first = false; return t0; }
      return t0 + 49_800 + (Date.now() - t0);
    };
    const ev = await events(await handle(post(hello, admin().token), { ...deps, now }));
    expect(ev.at(-1)).toEqual({ type: "continue" });
    const day = dayOf(new Date());
    const key = blobKeys.claudeTokens(day);
    expect(budgets.writes.filter((k) => k === key)).toHaveLength(1);
    expect(budgets.peek<{ used: number }>(key)?.used).toBeGreaterThanOrEqual(8000);
  });

  it("sends continue when the soft deadline passes", async () => {
    const { deps } = setup([{ hang: true, textBefore: "Working" }]);
    // The first clock read is the request start; afterwards the clock reads 49.8 s later, so ~200 ms remain.
    let first = true;
    const t0 = Date.now();
    const now = () => {
      if (first) { first = false; return t0; }
      return t0 + 49_800 + (Date.now() - t0);
    };
    const ev = await events(await handle(post(hello, admin().token), { ...deps, now }));
    expect(ev.map((e) => e.type)).toEqual(["start", "text", "continue"]);
  });

});
