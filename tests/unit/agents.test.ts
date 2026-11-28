// Agent cards (public) and agent prompts (server only), parsed from the real .claude/agents files.
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import {
  clearAgentCache,
  firstPersonalityParagraph,
  listAgentCards,
  loadAgentForChat,
  parseAgentFile,
  parseFrontmatter,
  FrontmatterError,
} from "../../netlify/functions/_shared/agents";
import { isAllowedModelId, modelForRoute, resolveModel } from "../../netlify/functions/_shared/models";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const EXPECTED: Record<string, { firstName: string; model: string }> = {
  "agent-console-engineer": { firstName: "Theo", model: "opus" },
  "api-integration-expert": { firstName: "Felix", model: "sonnet" },
  "meta-agent": { firstName: "Otto", model: "sonnet" },
  "mixology-expert": { firstName: "Lou", model: "sonnet" },
  "mobile-pwa-expert": { firstName: "Kit", model: "sonnet" },
  "netlify-engineer": { firstName: "Ruben", model: "sonnet" },
  orchestrator: { firstName: "Mara", model: "opus" },
  "qa-engineer": { firstName: "Pip", model: "sonnet" },
  "security-expert": { firstName: "Vera", model: "opus" },
  "software-architect": { firstName: "Ines", model: "opus" },
  "supabase-auth-engineer": { firstName: "Juno", model: "opus" },
  "ui-designer-apple-liquid-glass": { firstName: "Sable", model: "sonnet" },
  "ux-designer-apple-hig": { firstName: "Wren", model: "sonnet" },
};

beforeEach(() => clearAgentCache());

describe("listAgentCards on the real team", () => {
  it("parses all 13 agent files with name, model, role, personality, skills and knowledge paths", async () => {
    const warnings: string[] = [];
    const cards = await listAgentCards({ root: ROOT, warn: (m) => warnings.push(m) });
    expect(warnings).toEqual([]);
    expect(cards.map((c) => c.id).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const card of cards) {
      const want = EXPECTED[card.id];
      expect(want, card.id).toBeDefined();
      expect(card.firstName).toBe(want?.firstName);
      expect(card.modelAlias).toBe(want?.model);
      expect(card.role.length, card.id).toBeGreaterThan(20);
      expect(card.role.startsWith(`${card.firstName},`), card.id).toBe(false);
      expect(card.personality.length, card.id).toBeGreaterThan(40);
      expect(card.personality).not.toMatch(/\*\*|^#/);
      expect(card.skills.length, card.id).toBeGreaterThan(0);
      expect(card.knowledgeFiles.length, card.id).toBeGreaterThan(0);
      for (const f of card.knowledgeFiles) {
        expect(f.startsWith(`knowledge/${card.id}/`)).toBe(true);
        expect(f).not.toMatch(/node_modules|\/\./);
      }
    }
  });

  it("shows Theo's personality paragraph and his model label", async () => {
    const theo = (await listAgentCards({ root: ROOT })).find((c) => c.id === "agent-console-engineer");
    expect(theo?.personality).toMatch(/^You are Theo: methodical and transparent\./);
    expect(theo?.modelLabel).toBe("Claude Opus 5.5");
    expect(theo?.color).toBe("orange");
  });

  it("never puts the system prompt, skill or knowledge text in a card", async () => {
    const cards = await listAgentCards({ root: ROOT });
    const json = JSON.stringify(cards);
    expect(json).not.toContain("## Before you answer");
    expect(json).not.toContain("## Boundaries");
    expect(json).not.toContain("claude-opus-5-5"); // model IDs stay server-side
    for (const c of cards) {
      expect(Object.keys(c).sort()).toEqual(
        ["color", "firstName", "id", "knowledgeFiles", "modelAlias", "modelLabel", "personality", "role", "skills"].sort(),
      );
    }
  });
});

describe("loadAgentForChat (server only)", () => {
  it("returns the full body, preloaded skills and knowledge text for one agent", async () => {
    const p = await loadAgentForChat("agent-console-engineer", { root: ROOT });
    expect(p).not.toBeNull();
    expect(p?.apiModel).toBe("claude-opus-5-5");
    expect(p?.systemPrompt).toContain("## Personality");
    expect(p?.systemPrompt).toContain("## Boundaries");
    expect(p?.systemPrompt.startsWith("---")).toBe(false);
    expect(p?.skills.map((s) => s.name)).toContain("approval-pipeline");
    expect(p?.skills.every((s) => !s.text.startsWith("---"))).toBe(true);
    expect(p?.knowledge.map((k) => k.path)).toContain("knowledge/agent-console-engineer/docs/claude-models.md");
    expect(p?.knowledge.find((k) => k.path.endsWith("claude-models.md"))?.text).toContain("claude-sonnet-5-5");
  });

  it("returns null for unknown, traversal and malformed ids", async () => {
    for (const id of ["nobody", "../CLAUDE", "..", "agent-console-engineer/../x", "", "A", "x".repeat(70)]) {
      expect(await loadAgentForChat(id, { root: ROOT }), id).toBeNull();
    }
  });
});

describe("parseFrontmatter / parseAgentFile", () => {
  const good = [
    "---",
    "name: demo-agent",
    'description: "Dee, Does demo things: with a colon, and \\"quotes\\"."',
    "model: haiku",
    "color: pink",
    "skills:",
    "  - typescript",
    "  - automated-testing",
    "---",
    "",
    "You are **Dee**, the demo agent.",
    "",
    "## Personality",
    "You are Dee: **brisk**",
    "and `exact`.",
    "",
    "Second paragraph is not shown.",
    "",
    "## Boundaries",
    "- none",
  ].join("\n");

  it("handles quoted values with colons, lists, and the personality section", () => {
    const a = parseAgentFile("demo-agent", good);
    expect(a.card.firstName).toBe("Dee");
    expect(a.card.role).toBe('Does demo things: with a colon, and "quotes".');
    expect(a.card.modelAlias).toBe("haiku");
    expect(a.apiModel).toBe("claude-haiku-5-5");
    expect(a.card.skills).toEqual(["typescript", "automated-testing"]);
    expect(a.card.personality).toBe("You are Dee: brisk and exact.");
    expect(a.body.startsWith("You are **Dee**")).toBe(true);
  });

  it("accepts CRLF line endings", () => {
    expect(parseAgentFile("demo-agent", good.replace(/\n/g, "\r\n")).card.firstName).toBe("Dee");
  });

  it("rejects files without frontmatter on line 1, without a name, or whose name differs from the file", () => {
    expect(() => parseFrontmatter("\n---\nname: x\n---\n")).toThrow(FrontmatterError);
    expect(() => parseFrontmatter("---\nname: x\n")).toThrow(FrontmatterError);
    expect(() => parseAgentFile("demo-agent", "---\ndescription: d\n---\nbody")).toThrow();
    expect(() => parseAgentFile("other", good)).toThrow(/does not match/);
    expect(() => parseFrontmatter("---\nname: a\nname: b\n---\n")).toThrow(/duplicate/);
  });

  it("maps unknown models to the safe default and ignores unknown colours", () => {
    const a = parseAgentFile("demo-agent", good.replace("model: haiku", "model: gpt-9").replace("color: pink", "color: '#fff'"));
    expect(a.card.modelAlias).toBe("opus");
    expect(a.card.color).toBeNull();
  });

  it("skips nested maps such as a skill's metadata block", () => {
    const { data, body } = parseFrontmatter('---\nname: s\ndescription: "d"\nmetadata:\n  roster-id: S19\n  owner: x\n---\nBody\n');
    expect(data).toEqual({ name: "s", description: "d", metadata: [] });
    expect(body).toBe("Body\n");
  });

  it("returns an empty personality when the section is missing", () => {
    expect(firstPersonalityParagraph("# Title\n\nNo personality here.")).toBe("");
  });
});

describe("models allow-list", () => {
  it("maps every frontmatter alias to its current API model", () => {
    expect(resolveModel("opus").id).toBe("claude-opus-5-5");
    expect(resolveModel("sonnet").id).toBe("claude-sonnet-5-5");
    expect(resolveModel("haiku").id).toBe("claude-haiku-5-5");
    expect(resolveModel("fable").id).toBe("claude-fable-5-2");
    expect(resolveModel("inherit")).toMatchObject({ alias: "opus", fellBack: false });
    expect(resolveModel(undefined)).toMatchObject({ alias: "opus", fellBack: false });
    expect(resolveModel(" Sonnet ").alias).toBe("sonnet");
  });

  it("accepts full IDs only when they are on the allow-list", () => {
    expect(resolveModel("claude-sonnet-5-5")).toMatchObject({ alias: "sonnet", fellBack: false });
    expect(resolveModel("claude-opus-4-1")).toMatchObject({ alias: "opus", fellBack: true });
    expect(resolveModel("../../etc")).toMatchObject({ alias: "opus", fellBack: true });
    expect(isAllowedModelId("claude-fable-5-2")).toBe(true);
    expect(isAllowedModelId("claude-mythos-5-2")).toBe(false);
  });

  it("gives /api/vision a fixed server-side model", () => {
    expect(modelForRoute("vision").id).toBe("claude-opus-5-5");
  });
});

describe("knowledge listing", () => {
  let dir = "";
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });

  it("skips node_modules, dotfiles and binaries, and a broken agent file does not hide the others", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "pb-agents-"));
    await mkdir(path.join(dir, ".claude/agents"), { recursive: true });
    await mkdir(path.join(dir, "knowledge/demo-agent/docs/node_modules/x"), { recursive: true });
    await writeFile(path.join(dir, ".claude/agents/demo-agent.md"), "---\nname: demo-agent\ndescription: \"Dee, Demo.\"\n---\n## Personality\nCalm.\n");
    await writeFile(path.join(dir, ".claude/agents/broken.md"), "no frontmatter\n");
    await writeFile(path.join(dir, "knowledge/demo-agent/docs/a.md"), "# A\n");
    await writeFile(path.join(dir, "knowledge/demo-agent/docs/.env"), "SECRET=1\n");
    await writeFile(path.join(dir, "knowledge/demo-agent/docs/logo.png"), "png");
    await writeFile(path.join(dir, "knowledge/demo-agent/docs/node_modules/x/index.js"), "x");
    const warnings: string[] = [];
    const cards = await listAgentCards({ root: dir, warn: (m) => warnings.push(m) });
    expect(cards.map((c) => c.id)).toEqual(["demo-agent"]);
    expect(cards[0]?.knowledgeFiles).toEqual(["knowledge/demo-agent/docs/a.md"]);
    expect(warnings).toEqual([expect.stringContaining("skipped broken")]);
    const prompt = await loadAgentForChat("demo-agent", { root: dir });
    expect(prompt?.knowledge).toEqual([{ path: "knowledge/demo-agent/docs/a.md", text: "# A\n" }]);
    expect(prompt?.skills).toEqual([]);
  });
});
