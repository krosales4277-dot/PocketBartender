// Example 2: a manual tool-use loop for the Agent Console. Tools run inside our function;
// propose_change only STORES a proposal (never commits). All tool_results for one assistant
// turn go back in ONE user message, results first, with is_error for failures.
// Docs: ../../docs/claude-tool-use.md, project skill approval-pipeline
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";

const WRITE_ALLOW = [/^src\//, /^public\/(?!_headers$|_redirects$|sw\.js$)/, /^tests\//, /^docs\//, /^index\.html$/];
const READ_ALLOW = [/^src\//, /^public\//, /^tests\//, /^docs\//, /^README\.md$/, /^index\.html$/, /^package\.json$/];

export function safePath(p: string, allow: RegExp[]): boolean {
  if (p.length > 200 || /[\u0000-\u001f\\%]/.test(p) || p.startsWith("/") || p.split("/").some(s => s === ".." || s === "." || s === "")) return false;
  return allow.some(r => r.test(p));
}

const ProposeInput = z.object({
  summary: z.string().min(5).max(300),
  files: z.array(z.object({ path: z.string(), action: z.enum(["create", "update", "delete"]), content: z.string().max(200_000).optional() })).min(1).max(10),
}).strict();
const ReadInput = z.object({ path: z.string() }).strict();

export const TOOLS: Anthropic.Tool[] = [
  { name: "read_file", strict: true,
    description: "Read one text file from the main branch of the Pocket Bartender repository. Use it before proposing a change to a file so your proposal is based on the current content. Only paths under src/, public/, tests/, docs/, plus README.md, index.html and package.json can be read; other paths return an error. Files over 1 MB are refused.",
    input_schema: { type: "object", properties: { path: { type: "string", description: "Repository-relative path, e.g. src/lib/match.ts" } }, required: ["path"], additionalProperties: false } },
  { name: "propose_change", strict: true,
    description: "Propose a code change for the human lead to review. This does NOT commit anything: it stores a pending proposal that the lead approves or rejects in the console. Include the complete new content of every created or updated file. Allowed paths: src/, public/ (not _headers, _redirects or sw.js), tests/, docs/, index.html. At most 10 files. Explain the change and how to test it in the summary.",
    input_schema: { type: "object", additionalProperties: false, required: ["summary", "files"], properties: {
      summary: { type: "string" },
      files: { type: "array", items: { type: "object", additionalProperties: false, required: ["path", "action"], properties: {
        path: { type: "string" }, action: { type: "string", enum: ["create", "update", "delete"] }, content: { type: "string" } } } } } } },
];

type Deps = { readFile(path: string): Promise<string>; saveProposal(p: z.infer<typeof ProposeInput>): Promise<string> };

async function runTool(block: Anthropic.ToolUseBlock, deps: Deps): Promise<Anthropic.ToolResultBlockParam> {
  const fail = (msg: string): Anthropic.ToolResultBlockParam => ({ type: "tool_result", tool_use_id: block.id, content: msg, is_error: true });
  if (block.name === "read_file") {
    const input = ReadInput.safeParse(block.input);
    if (!input.success) return fail("Invalid input: expected { path: string }.");
    if (!safePath(input.data.path, READ_ALLOW)) return fail(`Path not readable: ${input.data.path}. Only src/, public/, tests/, docs/, README.md, index.html and package.json can be read.`);
    return { type: "tool_result", tool_use_id: block.id, content: await deps.readFile(input.data.path) };
  }
  if (block.name === "propose_change") {
    const input = ProposeInput.safeParse(block.input);                       // validate even with strict: true
    if (!input.success) return fail("Invalid proposal: " + input.error.issues.map(i => i.message).join("; "));
    const denied = input.data.files.filter(f => !safePath(f.path, WRITE_ALLOW)).map(f => f.path);
    if (denied.length) return fail(`These paths can't be changed from the console: ${denied.join(", ")}. Ask the lead to change them in a normal session.`);
    const id = await deps.saveProposal(input.data);
    return { type: "tool_result", tool_use_id: block.id, content: `Proposal ${id} stored. The lead will review the diff and approve or reject it.` };
  }
  return fail(`Unknown tool ${block.name}.`);
}

export async function runAgentTurn(client: Anthropic, system: string, messages: Anthropic.MessageParam[], deps: Deps, maxSteps = 6) {
  for (let step = 0; step < maxSteps; step++) {
    const msg = await client.messages.stream({ model: "claude-opus-5-5", max_tokens: 16000, output_config: { effort: "high" },
      system, tools: TOOLS, tool_choice: { type: "auto" }, messages }).finalMessage();
    messages.push({ role: "assistant", content: msg.content });
    if (msg.stop_reason === "refusal" || msg.stop_reason === "max_tokens") return { messages, stop: msg.stop_reason };
    if (msg.stop_reason !== "tool_use") return { messages, stop: msg.stop_reason };
    const toolUses = msg.content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
    const results = await Promise.all(toolUses.map(b => runTool(b, deps)));  // parallel calls → one user message
    messages.push({ role: "user", content: results });
  }
  return { messages, stop: "step_limit" as const };
}
