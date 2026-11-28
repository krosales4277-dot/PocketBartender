// Example 3: parse expert hand-off blocks, reject routes to unknown agents, and detect parallel tasks
// that would edit the same file. Run: node 03-validate-handoffs.ts
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

const AGENTS_DIR = new URL("../../../.claude/agents/", import.meta.url);
const TEAM = new Set(readdirSync(AGENTS_DIR).filter(f => f.endsWith(".md"))
  .map(f => readFileSync(new URL(f, AGENTS_DIR), "utf8").match(/^name:\s*(.+)$/m)![1].trim()));

type Handoff = { status: string; summary: string; changed: string[]; handoffs: { to: string; task: string }[]; questions: string };
export function parseHandoff(text: string): Handoff {
  const field = (k: string) => text.match(new RegExp(`^${k}:\\s*(.*)$`, "m"))?.[1].trim();
  const status = field("STATUS");
  if (!status || !["done", "blocked", "needs-review"].includes(status)) throw new Error("missing or invalid STATUS");
  const handoffs = [...text.matchAll(/^HANDOFF:\s*([a-z-]+):\s*(.+)$/gm)].map(m => ({ to: m[1], task: m[2].trim() }));
  for (const h of handoffs) if (!TEAM.has(h.to)) throw new Error(`unknown agent: ${h.to}`);
  if (handoffs.some(h => h.to === "orchestrator")) throw new Error("experts hand off to other experts, not to the orchestrator");
  return { status, summary: field("SUMMARY") ?? "", changed: (field("CHANGED") ?? "").split(",").map(s => s.trim()).filter(Boolean), handoffs, questions: field("QUESTIONS FOR LEAD") ?? "none" };
}

type Task = { id: string; owner: string; files: string[] };
/** Tasks in the same wave run in parallel; they must not share a file. */
export function fileConflicts(wave: Task[]): string[] {
  const seen = new Map<string, string>(); const out: string[] = [];
  for (const t of wave) for (const f of t.files) { if (seen.has(f)) out.push(`${f}: ${seen.get(f)} and ${t.id}`); else seen.set(f, t.id); }
  return out;
}

// --- prove it ---
assert.equal(TEAM.size, 13);
const block = readFileSync(new URL("./02-handoff-routing.md", import.meta.url), "utf8").split("```")[1];
const h = parseHandoff(block);
assert.equal(h.status, "needs-review");
assert.deepEqual(h.handoffs.map(x => x.to), ["security-expert", "qa-engineer"]);
assert.equal(h.changed.length, 3);
assert.throws(() => parseHandoff("STATUS: done\nHANDOFF: devops-guru: deploy it"), /unknown agent: devops-guru/);
assert.throws(() => parseHandoff("SUMMARY: forgot status"), /STATUS/);

assert.deepEqual(fileConflicts([
  { id: "wren-flow", owner: "ux-designer-apple-hig", files: ["docs/design/mocktail-filter.md"] },
  { id: "mixology-labels", owner: "mixology-expert", files: ["docs/notes/alcohol-labels.md"] },
  { id: "contract", owner: "software-architect", files: ["src/shared/contracts/prefs.ts"] },
]), []);
assert.deepEqual(fileConflicts([
  { id: "wren-flow", owner: "ux-designer-apple-hig", files: ["docs/design/mocktail-filter.md"] },
  { id: "sable-visual", owner: "ui-designer-apple-liquid-glass", files: ["docs/design/mocktail-filter.md"] },
]), ["docs/design/mocktail-filter.md: wren-flow and sable-visual"]);
console.log(`PASS 03-validate-handoffs: ${TEAM.size} agents known; routes validated; same-file parallel work detected`);
