// Run: node prove.ts  — scripted Claude turns over the documented SSE format; real SDK.
import assert from "node:assert/strict";
import Anthropic from "@anthropic-ai/sdk";
import { startMockAnthropic } from "../mock-anthropic.ts";
import { runAgentTurn, safePath } from "./tool-loop.ts";

// Unit checks on the path guard
for (const bad of ["../netlify.toml", "src/../.github/x.yml", "/etc/passwd", "src\\a.ts", "%2e%2e/x", "netlify/functions/x.mts", ".claude/agents/x.md", "public/_headers", "SRC/a.ts", "src//a.ts"])
  assert.equal(safePath(bad, [/^src\//, /^public\/(?!_headers$|_redirects$|sw\.js$)/]), false, bad);
assert.equal(safePath("src/lib/match.ts", [/^src\//]), true);

const mock = await startMockAnthropic([
  { stop_reason: "tool_use", content: [
    { type: "text", text: "Let me read the file and propose the fix." },
    { type: "tool_use", id: "toolu_read", name: "read_file", input: { path: "src/lib/match.ts" } },
    { type: "tool_use", id: "toolu_env", name: "read_file", input: { path: ".env" } },
    { type: "tool_use", id: "toolu_prop", name: "propose_change", input: { summary: "Rank exact matches first", files: [{ path: "src/lib/match.ts", action: "update", content: "export const x = 1;\n" }] } },
  ] },
  { stop_reason: "end_turn", content: [{ type: "text", text: "Proposal stored for your review." }] },
]);
try {
  const proposals: unknown[] = [];
  const client = new Anthropic({ apiKey: "test-key", baseURL: mock.baseURL, maxRetries: 0 });
  const out = await runAgentTurn(client, "You are the mobile-pwa-expert.", [{ role: "user", content: "Fix ranking." }], {
    readFile: async (p) => `// contents of ${p}`,
    saveProposal: async (p) => { proposals.push(p); return "p_0001"; },
  });
  assert.equal(out.stop, "end_turn");
  assert.equal(proposals.length, 1);

  const second = mock.requests[1].body;                       // what we sent back after the tool calls
  const toolMsg = second.messages.at(-1);
  assert.equal(toolMsg.role, "user");
  assert.deepEqual(toolMsg.content.map((b: any) => b.type), ["tool_result", "tool_result", "tool_result"], "results only, one message");
  assert.deepEqual(toolMsg.content.map((b: any) => b.tool_use_id), ["toolu_read", "toolu_env", "toolu_prop"]);
  assert.equal(toolMsg.content[1].is_error, true, ".env is refused");
  assert.equal(second.tool_choice.type, "auto");
  assert.ok(second.tools.every((t: any) => t.strict === true));
  console.log("PASS 02-tool-loop: 3 parallel tool calls answered in one message; .env refused; 1 proposal stored, nothing committed");
} finally { mock.close(); }
