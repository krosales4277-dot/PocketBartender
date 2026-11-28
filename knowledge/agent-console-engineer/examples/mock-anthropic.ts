// Test helper: a local HTTP server that speaks the Messages API's documented SSE format
// (message_start → content_block_* → message_delta → message_stop). Each request gets the
// next scripted turn. Lets us run the real @anthropic-ai/sdk without a key or network.
import { createServer, type Server } from "node:http";

export type Block = { type: "text"; text: string } | { type: "tool_use"; id: string; name: string; input: unknown };
export type Turn = { content: Block[]; stop_reason: "end_turn" | "tool_use" | "refusal" | "max_tokens" };

export async function startMockAnthropic(turns: Turn[]) {
  const requests: any[] = [];
  const server: Server = createServer(async (req, res) => {
    let body = ""; for await (const c of req) body += c;
    const parsed = JSON.parse(body); requests.push({ headers: req.headers, body: parsed });
    const turn = turns[Math.min(requests.length - 1, turns.length - 1)];
    const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream" });
    send("message_start", { type: "message_start", message: { id: `msg_${requests.length}`, type: "message", role: "assistant", model: parsed.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 25, output_tokens: 1 } } });
    send("ping", { type: "ping" });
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
    send("message_delta", { type: "message_delta", delta: { stop_reason: turn.stop_reason, stop_sequence: null }, usage: { output_tokens: 42 } });
    send("message_stop", { type: "message_stop" });
    res.end();
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  return { baseURL: `http://127.0.0.1:${(server.address() as any).port}`, requests, close: () => server.close() };
}
