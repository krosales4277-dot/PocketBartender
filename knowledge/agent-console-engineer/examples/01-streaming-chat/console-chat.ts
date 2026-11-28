// Example 1: the console chat function. Streams Claude's reply to the browser in a small,
// stable SSE format, stops before Netlify's 60 s limit, and checks stop_reason.
// Docs: ../../docs/claude-streaming.md, ../../docs/claude-messages-api.md
import Anthropic from "@anthropic-ai/sdk";

type ChatBody = { agent: { systemPrompt: string; apiModel: string }; messages: Anthropic.MessageParam[] };

export function makeChatHandler(client: Anthropic, opts = { softLimitMs: 50_000 }) {
  return async (req: Request): Promise<Response> => {
    const { agent, messages } = (await req.json()) as ChatBody;   // real code: Zod-validate + session check first
    const enc = new TextEncoder();
    const started = Date.now();

    const body = new ReadableStream<Uint8Array>({
      async start(controller) {
        const emit = (type: string, data: Record<string, unknown> = {}) =>
          controller.enqueue(enc.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
        try {
          const stream = client.messages.stream({
            model: agent.apiModel,
            max_tokens: 4000,
            output_config: { effort: "medium" },
            system: [{ type: "text", text: agent.systemPrompt, cache_control: { type: "ephemeral" } }],
            messages,
          });
          stream.on("text", (delta) => {
            if (Date.now() - started > opts.softLimitMs) { stream.abort(); return; }
            emit("text", { delta });
          });
          const final = await stream.finalMessage();
          if (final.stop_reason === "refusal") emit("error", { message: "The agent can't help with that request." });
          else emit("done", { stop_reason: final.stop_reason, output_tokens: final.usage.output_tokens });
        } catch (err) {
          if (Date.now() - started > opts.softLimitMs) emit("continue_needed");
          else emit("error", { message: "The agent is unavailable right now." });   // generic; details go to logs
        } finally {
          controller.close();
        }
      },
    });
    return new Response(body, { headers: { "content-type": "text/event-stream", "cache-control": "no-store" } });
  };
}
// In netlify/functions/console-chat.mts:
//   export default makeChatHandler(new Anthropic());
//   export const config = { path: "/api/console/chat", method: "POST" };
