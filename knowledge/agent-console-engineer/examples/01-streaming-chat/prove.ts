// Run: node prove.ts   — real SDK against the local mock that follows the documented SSE format.
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { startMockAnthropic } from "../mock-anthropic.ts";
import { makeChatHandler } from "./console-chat.ts";

const mock = await startMockAnthropic([{ content: [{ type: "text", text: "Try a Daiquiri: rum, lime and sugar, shaken hard." }], stop_reason: "end_turn" }]);
try {
  const client = new Anthropic({ apiKey: "test-key", baseURL: mock.baseURL, maxRetries: 0 });
  const handler = makeChatHandler(client);
  const res = await handler(new Request("https://pb.test/api/console/chat", { method: "POST", body: JSON.stringify({
    agent: { systemPrompt: "You are the mixology expert.", apiModel: "claude-opus-5-5" },
    messages: [{ role: "user", content: "I have rum and limes." }] }) }));
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const text = await res.text();
  const events = text.trim().split("\n\n").map(chunk => ({ type: chunk.split("\n")[0].slice(7), data: JSON.parse(chunk.split("\n")[1].slice(6)) }));
  const reply = events.filter(e => e.type === "text").map(e => e.data.delta).join("");
  assert.equal(reply, "Try a Daiquiri: rum, lime and sugar, shaken hard.");
  assert.deepEqual(events.at(-1), { type: "done", data: { stop_reason: "end_turn", output_tokens: 42 } });

  const sent = mock.requests[0];
  assert.equal(sent.headers["authorization"], "Bearer test-key", "SDK 1.x sends the key as a Bearer token");
  assert.equal(sent.headers["anthropic-version"], "2026-10-21");
  assert.ok(sent.headers["anthropic-version"], "SDK sends anthropic-version");
  assert.equal(sent.body.stream, true);
  assert.equal(sent.body.model, "claude-opus-5-5");
  assert.deepEqual(sent.body.output_config, { effort: "medium" });
  assert.equal(sent.body.system[0].cache_control.type, "ephemeral");
  console.log(`PASS 01-streaming-chat: ${events.filter(e => e.type === "text").length} text events, anthropic-version ${sent.headers["anthropic-version"]}`);
} finally { mock.close(); }
