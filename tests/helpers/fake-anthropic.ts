// A fake Messages API transport for @anthropic-ai/sdk: pass `fake.fetch` as the client's fetch. Each request
// gets the next scripted turn as a documented SSE stream (message_start → content_block_* → message_delta →
// message_stop). Turns can also fail before the stream (HTTP status) or in the middle (an `error` event).
export type FakeBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };

export type FakeTurn =
  | { content: FakeBlock[]; stop_reason: "end_turn" | "tool_use" | "refusal" | "max_tokens" | "pause_turn"; usage?: { input_tokens: number; output_tokens: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } }
  | { httpStatus: number; errorType: string }
  | { midStreamError: string; textBefore: string }
  /** Never finishes: the stream stalls until aborted (deadline tests). */
  | { hang: true; textBefore?: string };

export type FakeRequest = { url: string; headers: Headers; body: Record<string, unknown> };

export function createFakeAnthropic(turns: FakeTurn[]) {
  const requests: FakeRequest[] = [];
  const enc = new TextEncoder();
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const body = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
    requests.push({ url, headers: new Headers(init?.headers), body });
    const turn = turns[Math.min(requests.length - 1, turns.length - 1)];
    if (!turn) throw new Error("fake-anthropic: no turns scripted");
    if ("httpStatus" in turn) {
      return new Response(JSON.stringify({ type: "error", error: { type: turn.errorType, message: "internal upstream detail" } }), {
        status: turn.httpStatus,
        headers: { "content-type": "application/json", "retry-after": "7", "x-should-retry": "false" },
      });
    }
    const signal = init?.signal ?? undefined;
    const stream = new ReadableStream<Uint8Array>({
      async start(c) {
        const send = (event: string, data: unknown) => c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        const model = String(body.model);
        send("message_start", { type: "message_start", message: { id: `msg_${requests.length}`, type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } });
        send("ping", { type: "ping" });
        if ("midStreamError" in turn || "hang" in turn) {
          const text = turn.textBefore ?? "";
          if (text) {
            send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
            send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } });
          }
          if ("midStreamError" in turn) {
            send("error", { type: "error", error: { type: turn.midStreamError, message: "upstream detail" } });
            c.close();
            return;
          }
          await new Promise<void>((resolve) => {
            if (signal?.aborted) return resolve();
            signal?.addEventListener("abort", () => resolve(), { once: true });
          });
          try { c.error(new DOMException("aborted", "AbortError")); } catch { /* closed */ }
          return;
        }
        turn.content.forEach((b, index) => {
          if (b.type === "text") {
            send("content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } });
            for (const piece of b.text.match(/.{1,12}/gs) ?? []) send("content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: piece } });
          } else {
            send("content_block_start", { type: "content_block_start", index, content_block: { type: "tool_use", id: b.id, name: b.name, input: {} } });
            send("content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
          }
          send("content_block_stop", { type: "content_block_stop", index });
        });
        const u = turn.usage ?? { input_tokens: 100, output_tokens: 50 };
        send("message_delta", { type: "message_delta", delta: { stop_reason: turn.stop_reason, stop_sequence: null }, usage: { output_tokens: u.output_tokens, input_tokens: u.input_tokens, cache_creation_input_tokens: u.cache_creation_input_tokens ?? 0, cache_read_input_tokens: u.cache_read_input_tokens ?? 0 } });
        send("message_stop", { type: "message_stop" });
        c.close();
      },
    });
    return new Response(stream, { status: 200, headers: { "content-type": "text/event-stream", "request-id": `req_${requests.length}` } });
  };
  return { fetch: fetchImpl, requests };
}
