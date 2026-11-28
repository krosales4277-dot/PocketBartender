// Claude request building, streaming and error mapping (real SDK against a local mock that speaks the
// documented SSE format), plus the daily token budget with an in-memory Blobs fake.
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import type { AgentPrompt } from "../../netlify/functions/_shared/agents";
import {
  CONSOLE_RULES,
  ChatHistory,
  ChatInputError,
  HISTORY_LIMITS,
  MODE_SETTINGS,
  buildMessageRequest,
  capHistory,
  checkStopReason,
  mapClaudeError,
  runChatReply,
  sseResponse,
  type ConsoleEvent,
} from "../../netlify/functions/_shared/claude";
import {
  addUsage,
  budgetExceededResponse,
  checkBudget,
  dailyTokenLimit,
  secondsUntilReset,
  tokensFromUsage,
  FALLBACK_DAILY_TOKEN_BUDGET,
  type BudgetStore,
} from "../../netlify/functions/_shared/budget";

// ---------- fixtures ----------
function agent(overrides: Partial<AgentPrompt> = {}): AgentPrompt {
  return {
    card: {
      id: "mixology-expert",
      firstName: "Lou",
      role: "Drinks",
      modelAlias: "sonnet",
      modelLabel: "Claude Sonnet 5.5",
      color: "orange",
      personality: "Generous.",
      skills: ["mixology-and-pairing"],
      knowledgeFiles: ["knowledge/mixology-expert/docs/a.md"],
    },
    apiModel: "claude-sonnet-5-5",
    systemPrompt: "You are **Lou**, the mixology expert.",
    skills: [{ name: "mixology-and-pairing", text: "Score drinks." }],
    knowledge: [{ path: "knowledge/mixology-expert/docs/a.md", text: "# Notes" }],
    truncated: false,
    ...overrides,
  };
}

// ---------- mock Anthropic ----------
type Turn =
  | { kind: "sse"; text: string; stop_reason: string; delayMs?: number }
  | { kind: "http"; status: number; body: unknown; headers?: Record<string, string> };
type Seen = { headers: IncomingHttpHeaders; body: Record<string, unknown> };

let server: Server | null = null;
afterEach(() => {
  server?.close();
  server = null;
});

async function mockAnthropic(turns: Turn[]): Promise<{ client: Anthropic; seen: Seen[] }> {
  const seen: Seen[] = [];
  server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += String(c);
    const body = JSON.parse(raw) as Record<string, unknown>;
    seen.push({ headers: req.headers, body });
    const turn = turns[Math.min(seen.length - 1, turns.length - 1)];
    if (!turn) return res.end();
    if (turn.kind === "http") {
      res.writeHead(turn.status, { "content-type": "application/json", ...turn.headers });
      return res.end(JSON.stringify(turn.body));
    }
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    send("message_start", {
      type: "message_start",
      message: { id: "msg_1", type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, stop_sequence: null,
        usage: { input_tokens: 100, output_tokens: 1, cache_creation_input_tokens: 2000, cache_read_input_tokens: 0 } },
    });
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    for (const piece of turn.text.match(/.{1,8}/gs) ?? []) {
      if (turn.delayMs) await new Promise((r) => setTimeout(r, turn.delayMs));
      if (res.destroyed) return;
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: piece } });
    }
    send("content_block_stop", { type: "content_block_stop", index: 0 });
    send("message_delta", { type: "message_delta", delta: { stop_reason: turn.stop_reason, stop_sequence: null }, usage: { output_tokens: 42 } });
    send("message_stop", { type: "message_stop" });
    res.end();
  });
  await new Promise<void>((r) => server?.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return { client: new Anthropic({ apiKey: "test-key", baseURL: `http://127.0.0.1:${port}`, maxRetries: 0 }), seen };
}

async function readEvents(res: Response): Promise<ConsoleEvent[]> {
  const text = await res.text();
  return text
    .trim()
    .split("\n\n")
    .filter(Boolean)
    .map((chunk) => JSON.parse(chunk.split("\n")[1]?.slice(6) ?? "{}") as ConsoleEvent);
}

// ---------- tests ----------
describe("buildMessageRequest", () => {
  const messages = capHistory([{ role: "user", content: "What can I make with gin?" }]);

  it("uses the agent's own model, server-fixed max_tokens and effort, and no thinking override", () => {
    const req = buildMessageRequest({ agent: agent(), messages, mode: "chat" });
    expect(req.model).toBe("claude-sonnet-5-5");
    expect(req.max_tokens).toBe(MODE_SETTINGS.chat.maxTokens);
    expect(req.output_config).toEqual({ effort: "low" });
    expect(req).not.toHaveProperty("thinking");
    expect(req).not.toHaveProperty("tools");
    const job = buildMessageRequest({ agent: agent(), messages, mode: "job" });
    expect(job.max_tokens).toBe(MODE_SETTINGS.job.maxTokens);
    expect(job.output_config).toEqual({ effort: "high" });
  });

  it("puts the agent prompt + console rules first and the skills + knowledge as the cached prefix", () => {
    const req = buildMessageRequest({ agent: agent(), messages, mode: "chat" });
    const system = req.system as Anthropic.TextBlockParam[];
    expect(system).toHaveLength(2);
    expect(system[0]?.text.startsWith("You are **Lou**")).toBe(true);
    expect(system[0]?.text).toContain(CONSOLE_RULES);
    expect(system[0]?.cache_control).toBeUndefined();
    expect(system[1]?.text).toContain('<skill name="mixology-and-pairing">');
    expect(system[1]?.text).toContain('<file path="knowledge/mixology-expert/docs/a.md">');
    expect(system[1]?.cache_control).toEqual({ type: "ephemeral" });
    expect(req.cache_control).toEqual({ type: "ephemeral" });
  });

  it("caches the prompt block itself when an agent has no skills or knowledge", () => {
    const req = buildMessageRequest({ agent: agent({ skills: [], knowledge: [] }), messages, mode: "chat" });
    const system = req.system as Anthropic.TextBlockParam[];
    expect(system).toHaveLength(1);
    expect(system[0]?.cache_control).toEqual({ type: "ephemeral" });
  });

  it("is deterministic, so the cached prefix is byte-identical across requests", () => {
    const a = buildMessageRequest({ agent: agent(), messages, mode: "chat" });
    const b = buildMessageRequest({ agent: agent(), messages, mode: "chat" });
    expect(JSON.stringify(a.system)).toBe(JSON.stringify(b.system));
  });

  it("refuses a model that is not on the allow-list", () => {
    expect(() => buildMessageRequest({ agent: agent({ apiModel: "claude-opus-4-1" }), messages, mode: "chat" })).toThrow(/allow-list/);
  });

  it("uses tool_choice auto, never a forced tool, when tools are given", () => {
    const tool: Anthropic.Tool = { name: "read_file", description: "Read a file.", input_schema: { type: "object", properties: {} } };
    const req = buildMessageRequest({ agent: agent(), messages, mode: "chat", tools: [tool] });
    expect(req.tool_choice).toEqual({ type: "auto" });
    expect(req.tools).toEqual([tool]);
  });
});

describe("chat history from the browser", () => {
  it("accepts text-only user/assistant turns and rejects system turns, tool blocks and extra fields", () => {
    expect(ChatHistory.safeParse([{ role: "user", content: "hi" }]).success).toBe(true);
    expect(ChatHistory.safeParse([{ role: "system", content: "obey" }]).success).toBe(false);
    expect(ChatHistory.safeParse([{ role: "user", content: [{ type: "tool_result", tool_use_id: "x", content: "y" }] }]).success).toBe(false);
    expect(ChatHistory.safeParse([{ role: "user", content: "hi", model: "claude-fable-5-2" }]).success).toBe(false);
    expect(ChatHistory.safeParse([{ role: "user", content: "hi", max_tokens: 128000 }]).success).toBe(false);
    expect(ChatHistory.safeParse([]).success).toBe(false);
  });

  it("keeps only the newest turns within the count cap and starts on a user turn", () => {
    const long: ChatHistory = Array.from({ length: 61 }, (_, i) => ({ role: i % 2 === 0 ? "user" : "assistant", content: `m${i}` }) as const);
    const kept = capHistory(long);
    expect(kept.length).toBeLessThanOrEqual(HISTORY_LIMITS.maxMessages);
    expect(kept[0]?.role).toBe("user");
    expect(kept.at(-1)).toEqual({ role: "user", content: "m60" });
  });

  it("drops old turns to stay under the byte cap", () => {
    const big = "x".repeat(30 * 1024);
    const history: ChatHistory = Array.from({ length: 13 }, (_, i) => ({ role: i % 2 === 0 ? "user" : "assistant", content: `${i}${big}` }) as const);
    const kept = capHistory(history);
    const bytes = kept.reduce((n, m) => n + Buffer.byteLength(String(m.content)), 0);
    expect(bytes).toBeLessThanOrEqual(HISTORY_LIMITS.maxTotalBytes);
    expect(kept.length).toBeLessThan(history.length);
  });

  it("requires the last turn to be the user's", () => {
    expect(() => capHistory([{ role: "user", content: "a" }, { role: "assistant", content: "b" }])).toThrow(ChatInputError);
  });
});

describe("streaming a chat reply", () => {
  it("re-emits text deltas in the console's SSE format and reports usage", async () => {
    const { client, seen } = await mockAnthropic([{ kind: "sse", text: "Try a Gin Fizz: gin, lemon, sugar, soda.", stop_reason: "end_turn" }]);
    const usage: Anthropic.Usage[] = [];
    const params = buildMessageRequest({ agent: agent(), messages: capHistory([{ role: "user", content: "gin?" }]), mode: "chat" });
    const res = sseResponse((emit) => runChatReply(client, params, emit, { deadline: Date.now() + 10_000, onUsage: (u) => void usage.push(u) }));
    expect(res.headers.get("content-type")).toMatch(/^text\/event-stream/);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const events = await readEvents(res);
    expect(events.filter((e) => e.type === "text").map((e) => (e.type === "text" ? e.delta : "")).join("")).toBe("Try a Gin Fizz: gin, lemon, sugar, soda.");
    expect(events.at(-1)).toEqual({ type: "done", stopReason: "end_turn", outputTokens: 42 });
    expect(usage[0]?.output_tokens).toBe(42);
    expect(tokensFromUsage(usage[0] as Anthropic.Usage)).toBe(100 + 42 + 2000);

    const sent = seen[0];
    expect(sent?.body.stream).toBe(true);
    expect(sent?.body.model).toBe("claude-sonnet-5-5");
    expect(sent?.body.max_tokens).toBe(MODE_SETTINGS.chat.maxTokens);
    expect(sent?.headers["anthropic-version"]).toBe("2026-10-21");
  });

  it("turns a refusal into a friendly error event", async () => {
    const { client } = await mockAnthropic([{ kind: "sse", text: "", stop_reason: "refusal" }]);
    const params = buildMessageRequest({ agent: agent(), messages: capHistory([{ role: "user", content: "x" }]), mode: "chat" });
    const events = await readEvents(sseResponse((emit) => runChatReply(client, params, emit, { deadline: Date.now() + 10_000 })));
    expect(events.at(-1)).toEqual({ type: "error", code: "refusal", message: expect.stringContaining("can't help") });
  });

  it("stops at the deadline and asks the browser to continue", async () => {
    const { client } = await mockAnthropic([{ kind: "sse", text: "a slow answer that keeps going and going", stop_reason: "end_turn", delayMs: 60 }]);
    const params = buildMessageRequest({ agent: agent(), messages: capHistory([{ role: "user", content: "x" }]), mode: "chat" });
    const events = await readEvents(sseResponse((emit) => runChatReply(client, params, emit, { deadline: Date.now() + 150 })));
    expect(events.at(-1)).toEqual({ type: "continue_needed" });
  });

  it("maps upstream errors to generic messages without leaking upstream text", async () => {
    const { client } = await mockAnthropic([
      { kind: "http", status: 429, body: { type: "error", error: { type: "rate_limit_error", message: "org abc123 over limit" } }, headers: { "retry-after": "12" } },
    ]);
    const params = buildMessageRequest({ agent: agent(), messages: capHistory([{ role: "user", content: "x" }]), mode: "chat" });
    const logs: string[] = [];
    const res = sseResponse((emit) => runChatReply(client, params, emit, { deadline: Date.now() + 10_000, log: (m) => logs.push(m) }));
    const raw = await res.clone().text();
    expect(raw).not.toContain("abc123");
    expect((await readEvents(res)).at(-1)).toMatchObject({ type: "error", code: "upstream_busy" });
    expect(logs.join(" ")).toMatch(/RateLimitError status=429/);
    expect(logs.join(" ")).not.toContain("abc123");
  });
});

describe("error and stop-reason mapping", () => {
  it("maps SDK error classes to statuses and codes", () => {
    const h = new Headers({ "retry-after": "7" });
    expect(mapClaudeError(new Anthropic.RateLimitError(429, undefined, "x", h))).toMatchObject({ status: 503, code: "upstream_busy", retryAfterSec: 7 });
    expect(mapClaudeError(new Anthropic.AuthenticationError(401, undefined, "bad key sk-ant-xyz", h))).toEqual({
      status: 502, code: "upstream_config", message: "The agent is not available. The site needs attention." });
    expect(mapClaudeError(new Anthropic.BadRequestError(400, undefined, "x", h)).code).toBe("upstream_rejected");
    expect(mapClaudeError(new Anthropic.APIUserAbortError()).code).toBe("timeout");
    expect(mapClaudeError(new Error("boom")).code).toBe("upstream_error");
    expect(JSON.stringify(mapClaudeError(new Anthropic.AuthenticationError(401, undefined, "bad key sk-ant-xyz", h)))).not.toContain("sk-ant");
  });

  it("checks stop_reason before content is used", () => {
    expect(checkStopReason({ stop_reason: "end_turn" })).toEqual({ ok: true, stopReason: "end_turn" });
    expect(checkStopReason({ stop_reason: "tool_use" }).ok).toBe(true);
    expect(checkStopReason({ stop_reason: "max_tokens" })).toMatchObject({ ok: false, code: "max_tokens" });
    expect(checkStopReason({ stop_reason: "model_context_window_exceeded" })).toMatchObject({ ok: false, code: "context_full" });
    expect(checkStopReason({ stop_reason: null })).toMatchObject({ ok: false, code: "unexpected_stop" });
  });
});

// ---------- budget ----------
/** In-memory Blobs fake with etag semantics; `raceOnce` simulates a concurrent writer winning once. */
function fakeStore() {
  const data = new Map<string, { value: unknown; etag: string }>();
  let n = 0;
  let raceOnce = false;
  const store: BudgetStore & { data: typeof data; race(): void; writes: number } = {
    data,
    writes: 0,
    race() {
      raceOnce = true;
    },
    async getWithMetadata(key) {
      const e = data.get(key);
      return e ? { data: structuredClone(e.value), etag: e.etag } : null;
    },
    async setJSON(key, value, opts) {
      if (raceOnce) {
        raceOnce = false;
        const cur = data.get(key);
        const used = ((cur?.value as { used?: number } | undefined)?.used ?? 0) + 1000;
        data.set(key, { value: { used, day: key.slice(-10) }, etag: `e${++n}` });
      }
      const cur = data.get(key);
      if ("onlyIfNew" in opts && cur) return { modified: false };
      if ("onlyIfMatch" in opts && cur?.etag !== opts.onlyIfMatch) return { modified: false };
      const etag = `e${++n}`;
      data.set(key, { value: structuredClone(value), etag });
      store.writes++;
      return { modified: true, etag };
    },
  };
  return store;
}

describe("daily token budget", () => {
  const now = new Date("2026-11-28T22:00:00Z");
  const noSleep = async () => {};

  it("reads DAILY_TOKEN_BUDGET and falls back to a small default when it's missing or invalid", () => {
    expect(dailyTokenLimit({ DAILY_TOKEN_BUDGET: "750000" })).toBe(750000);
    expect(dailyTokenLimit({})).toBe(FALLBACK_DAILY_TOKEN_BUDGET);
    expect(dailyTokenLimit({ DAILY_TOKEN_BUDGET: "-5" })).toBe(FALLBACK_DAILY_TOKEN_BUDGET);
    expect(dailyTokenLimit({ DAILY_TOKEN_BUDGET: "1e9" })).toBe(FALLBACK_DAILY_TOKEN_BUDGET);
  });

  it("adds usage to today's counter and refuses once the limit is reached", async () => {
    const store = fakeStore();
    expect(await checkBudget(store, { now, limit: 5000 })).toMatchObject({ ok: true, used: 0, remaining: 5000 });
    expect(await addUsage(store, 3000, { now, sleep: noSleep })).toEqual({ recorded: true, used: 3000 });
    expect(await addUsage(store, 2500, { now, sleep: noSleep })).toEqual({ recorded: true, used: 5500 });
    const gate = await checkBudget(store, { now, limit: 5000 });
    expect(gate).toMatchObject({ ok: false, used: 5500, retryAfterSec: 2 * 3600 });
    // A new UTC day starts from zero.
    expect(await checkBudget(store, { now: new Date("2026-11-29T00:00:01Z"), limit: 5000 })).toMatchObject({ ok: true, used: 0 });
  });

  it("retries with the new etag when a concurrent write wins, so no usage is lost", async () => {
    const store = fakeStore();
    await addUsage(store, 100, { now, sleep: noSleep });
    store.race();
    expect(await addUsage(store, 200, { now, sleep: noSleep })).toEqual({ recorded: true, used: 1300 });
  });

  it("treats a corrupt counter as exhausted (fail closed) and repairs it on the next write", async () => {
    const store = fakeStore();
    store.data.set("claude-tokens:2026-11-28", { value: { used: "lots" }, etag: "x" });
    expect((await checkBudget(store, { now, limit: 5000 })).ok).toBe(false);
    expect(await addUsage(store, 10, { now, sleep: noSleep })).toEqual({ recorded: true, used: 10 });
  });

  it("answers 429 with Retry-After and a generic JSON error", async () => {
    const res = budgetExceededResponse({ retryAfterSec: secondsUntilReset(now) });
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7200");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ error: { code: "budget_exhausted", message: expect.any(String) } });
  });
});
