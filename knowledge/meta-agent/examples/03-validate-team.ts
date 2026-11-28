// Example 3: the checks meta-agent runs after every agent/skill change.
// Run: node 03-validate-team.ts   (reads the real .claude/ folder of this repo)
import assert from "node:assert/strict";
import { readdirSync, readFileSync, existsSync } from "node:fs";
import { parse } from "yaml";

const root = new URL("../../../", import.meta.url);
const fm = (text: string, file: string) => {
  assert.ok(text.startsWith("---\n"), `${file}: frontmatter must start on line 1`);
  return parse(text.split("---\n")[1]) as Record<string, any>;
};
const BUNDLED = new Set(["claude-api", "code-review", "verify", "run", "debug", "loop", "batch", "doctor", "simplify", "init", "security-review", "ship", "ship-local", "steward", "synced"]);
const COLORS = new Set(["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"]);
const problems: string[] = [];

const skillsDir = new URL(".claude/skills/", root);
const skills = new Map<string, Record<string, any>>();
for (const dir of readdirSync(skillsDir)) {
  const f = new URL(`${dir}/SKILL.md`, skillsDir);
  if (!existsSync(f)) { problems.push(`${dir}: no SKILL.md`); continue; }
  const s = fm(readFileSync(f, "utf8"), dir); skills.set(dir, s);
  if (s.name !== dir) problems.push(`${dir}: name "${s.name}" ≠ folder`);
  if (!/^[a-z0-9-]{1,64}$/.test(dir)) problems.push(`${dir}: name must be lowercase/digits/hyphens, ≤ 64`);
  if (!s.description || s.description.length > 1024) problems.push(`${dir}: description missing or > 1024 chars`);
  if (s["disable-model-invocation"]) problems.push(`${dir}: disable-model-invocation blocks preloading`);
  if (BUNDLED.has(dir)) problems.push(`${dir}: shadows a bundled/reserved skill`);
}

const agentsDir = new URL(".claude/agents/", root);
let agents = 0;
for (const file of readdirSync(agentsDir).filter(f => f.endsWith(".md"))) {
  const text = readFileSync(new URL(file, agentsDir), "utf8"); const a = fm(text, file); agents++;
  if (!a.name || /:/.test(a.name) || a.name.startsWith("-") || a.name.length > 256) problems.push(`${file}: bad name`);
  if (!a.description) problems.push(`${file}: no description (file would be skipped)`);
  if (a.color && !COLORS.has(a.color)) problems.push(`${file}: bad color`);
  const list: string[] = a.skills ?? [];
  if (new Set(list).size > 32) problems.push(`${file}: > 32 skills (extras not preloaded)`);
  for (const s of list) if (!skills.has(s)) problems.push(`${file}: skill "${s}" not found`);
  const hasAgentTool = /\bAgent\b/.test(String(a.tools ?? ""));
  if (hasAgentTool !== (a.name === "orchestrator")) problems.push(`${file}: only the orchestrator may have the Agent tool`);
  if (!/^## Personality$/m.test(text)) problems.push(`${file}: no ## Personality section (console shows it)`);
  if (!/^## Before you answer$/m.test(text)) problems.push(`${file}: no ## Before you answer section`);
  if (!existsSync(new URL(`knowledge/${a.name}/docs/`, root)) || !existsSync(new URL(`knowledge/${a.name}/examples/`, root)))
    problems.push(`${file}: knowledge/${a.name}/docs and /examples must exist`);
}
assert.deepEqual(problems, []);
console.log(`PASS 03-validate-team: ${agents} agents and ${skills.size} skills valid and wired`);
