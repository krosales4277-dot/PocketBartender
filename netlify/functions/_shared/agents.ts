// Agent files → console agent cards (public) and chat prompts (server only).
//
// Source format: .claude/agents/<id>.md = YAML frontmatter on line 1 + Markdown body (the system prompt).
// Docs: docs/04-agent-console.md §2, skill agent-authoring. Netlify must ship these files with the
// functions via `included_files` (owned by netlify-engineer):
//   .claude/agents/*.md, .claude/skills/*/SKILL.md, knowledge/<agent>/** (never knowledge/node_modules)
//
// Two surfaces, on purpose:
//   - listAgentCards()   → AgentCard[]   safe for the browser: no system prompt, no skill or knowledge text.
//   - loadAgentForChat() → AgentPrompt   SERVER ONLY: full body + preloaded skills + knowledge text.
// Never return an AgentPrompt (or any of its text) in a response.
import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { AGENT_COLORS, type AgentCard } from "../../../src/shared/contracts/console";
import { resolveModel } from "./models";

export type { AgentCard };

// ---------- limits ----------
export const AGENT_LIMITS = Object.freeze({
  maxAgentFileBytes: 64 * 1024,
  maxSkillFileBytes: 32 * 1024,
  maxSkillsBytes: 160 * 1024,
  maxKnowledgeFileBytes: 64 * 1024,
  maxKnowledgeBytes: 256 * 1024,
  maxKnowledgeFiles: 60,
});

const KNOWLEDGE_TEXT_EXT = new Set([".md", ".ts", ".mts", ".js", ".mjs", ".json", ".sh", ".sql", ".txt", ".yml", ".yaml", ".html", ".css"]);
const KNOWLEDGE_SKIP_DIRS = new Set(["node_modules", "test-results", "playwright-report", "dist"]);

export const AGENT_ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
/** Paths the AgentCard contract accepts for knowledgeFiles. */
const KNOWLEDGE_PATH_RE = /^knowledge\/[A-Za-z0-9._/-]{1,200}$/;
const MAX_ROLE_CHARS = 1000;
const MAX_PERSONALITY_CHARS = 2000;
const MAX_FIRST_NAME_CHARS = 40;

// ---------- types ----------
export type AgentPrompt = {
  card: AgentCard;
  /** API model ID from models.ts. */
  apiModel: string;
  /** The agent file body (its system prompt). */
  systemPrompt: string;
  skills: { name: string; text: string }[];
  knowledge: { path: string; text: string }[];
  /** True when a size cap dropped or cut any skill/knowledge text. */
  truncated: boolean;
};

// ---------- frontmatter ----------
export type FrontmatterValue = string | string[];
export class FrontmatterError extends Error {}

/**
 * Parse the YAML subset our agent and skill files use: `key: scalar`, quoted scalars, and block lists
 * (`key:` followed by `  - item`). Frontmatter must start on line 1. Throws FrontmatterError otherwise.
 * Deliberately small: no anchors, no flow maps, no multi-line scalars (none are used in this repo).
 */
export function parseFrontmatter(source: string): { data: Record<string, FrontmatterValue>; body: string } {
  const text = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) throw new FrontmatterError("frontmatter must start on line 1");
  const end = text.indexOf("\n---", 3);
  if (end === -1) throw new FrontmatterError("frontmatter is not closed");
  const afterClose = text.indexOf("\n", end + 4);
  const head = text.slice(4, end);
  const body = afterClose === -1 ? "" : text.slice(afterClose + 1);

  const data: Record<string, FrontmatterValue> = {};
  let listKey: string | null = null;
  for (const raw of head.split("\n")) {
    if (raw.trim() === "" || raw.trimStart().startsWith("#")) continue;
    const item = /^\s+-\s+(.*)$/.exec(raw);
    if (item) {
      if (listKey === null) throw new FrontmatterError("list item without a key");
      const list = data[listKey];
      if (!Array.isArray(list)) throw new FrontmatterError("list item under a scalar key");
      list.push(unquote(item[1] ?? ""));
      continue;
    }
    if (/^\s+[A-Za-z_][A-Za-z0-9_-]*:(\s|$)/.test(raw)) {
      // Nested map (e.g. skills' `metadata:`): not used by the console, so skip its entries.
      if (listKey === null) throw new FrontmatterError("nested key without a parent");
      continue;
    }
    const kv = /^([A-Za-z_][A-Za-z0-9_-]*):(?:\s+(.*))?$/.exec(raw);
    if (!kv || kv[1] === undefined) throw new FrontmatterError("unsupported frontmatter line");
    const key = kv[1];
    if (Object.prototype.hasOwnProperty.call(data, key)) throw new FrontmatterError(`duplicate key ${key}`);
    const value = (kv[2] ?? "").trim();
    if (value === "") {
      data[key] = [];
      listKey = key;
    } else {
      data[key] = unquote(value);
      listKey = null;
    }
  }
  return { data, body };
}

function unquote(v: string): string {
  const s = v.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(s);
      if (typeof parsed === "string") return parsed;
    } catch {
      /* fall through */
    }
    throw new FrontmatterError("bad double-quoted value");
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s.replace(/\s+#.*$/, "");
}

const AgentFrontmatter = z.object({
  name: z.string().regex(AGENT_ID_RE),
  description: z.string().min(1).max(1536),
  model: z.string().max(100).optional(),
  color: z.string().optional(),
  skills: z.array(z.string().regex(AGENT_ID_RE)).max(32).optional(),
});

// ---------- pure parsing ----------
export type ParsedAgent = { card: Omit<AgentCard, "knowledgeFiles">; apiModel: string; body: string };

/** Parse one agent file. `fileId` is the filename without `.md`; it must equal `name`. Pure, throws on invalid input. */
export function parseAgentFile(fileId: string, source: string): ParsedAgent {
  const { data, body } = parseFrontmatter(source);
  const fm = AgentFrontmatter.parse({
    name: data.name,
    description: data.description,
    model: data.model,
    color: data.color,
    skills: data.skills,
  });
  if (fm.name !== fileId) throw new FrontmatterError("name does not match file name");
  const model = resolveModel(fm.model);
  // D8 follow-up: an unknown model is refused, never silently replaced. The agent is skipped (and logged).
  if (!model.ok) throw new FrontmatterError("model not on the allow-list");
  const { firstName, role } = splitDescription(fm.description, body, fm.name);
  const color = (AGENT_COLORS as readonly string[]).includes(fm.color ?? "") ? (fm.color as AgentCard["color"]) : null;
  return {
    card: {
      id: fm.name,
      firstName: clip(firstName, MAX_FIRST_NAME_CHARS) || fm.name.slice(0, MAX_FIRST_NAME_CHARS),
      role: clip(role, MAX_ROLE_CHARS) || fm.name,
      modelAlias: model.alias,
      modelLabel: model.label,
      color,
      personality: clip(firstPersonalityParagraph(body), MAX_PERSONALITY_CHARS),
      skills: fm.skills ?? [],
    },
    apiModel: model.id,
    body: body.trim(),
  };
}

function clip(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

/** "Theo, Builds and runs …" → firstName "Theo", role "Builds and runs …". Body `You are **Theo**` wins for the name. */
export function splitDescription(description: string, body: string, id: string): { firstName: string; role: string } {
  const fromBody = /You are \*\*([^*\n]{1,40})\*\*/.exec(body)?.[1]?.trim();
  const m = /^([A-Z][A-Za-z'-]{0,39}),\s+(.+)$/s.exec(description.trim());
  const firstName = fromBody ?? m?.[1] ?? id;
  const role = m && (!fromBody || m[1] === fromBody) ? (m[2] ?? "").trim() : description.trim();
  return { firstName, role };
}

/** First paragraph under the `## Personality` heading, as plain text (bold/italic/code markers removed). */
export function firstPersonalityParagraph(body: string): string {
  const lines = body.replace(/\r\n?/g, "\n").split("\n");
  const start = lines.findIndex((l) => /^##\s+Personality\s*$/i.test(l.trim()));
  if (start === -1) return "";
  const para: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,6}\s/.test(line.trim())) break;
    if (line.trim() === "") {
      if (para.length) break;
      continue;
    }
    para.push(line.trim());
  }
  return para.join(" ").replace(/\*\*|__|`/g, "").replace(/\s+/g, " ").trim();
}

// ---------- filesystem ----------
export type AgentSourceOptions = {
  /** Repo root (where .claude/ and knowledge/ live). Defaults to process.cwd() (Netlify places included_files there). */
  root?: string;
  /** Logger for skipped files; never receives file contents. */
  warn?: (msg: string) => void;
};

const cardCache = new Map<string, Promise<Map<string, ParsedAgentWithFiles>>>();
type ParsedAgentWithFiles = ParsedAgent & { knowledgeFiles: string[] };

function rootOf(opts?: AgentSourceOptions): string {
  return path.resolve(opts?.root ?? process.cwd());
}

/** Clear the per-process cache (tests). Agent files only change with a deploy, so production never needs this. */
export function clearAgentCache(): void {
  cardCache.clear();
}

async function loadAll(opts?: AgentSourceOptions): Promise<Map<string, ParsedAgentWithFiles>> {
  const root = rootOf(opts);
  let cached = cardCache.get(root);
  if (!cached) {
    cached = readAllAgents(root, opts?.warn ?? ((m) => console.warn(m)));
    cardCache.set(root, cached);
    cached.catch(() => cardCache.delete(root));
  }
  return cached;
}

async function readAllAgents(root: string, warn: (m: string) => void): Promise<Map<string, ParsedAgentWithFiles>> {
  const dir = path.join(root, ".claude", "agents");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".md")).sort();
  const out = new Map<string, ParsedAgentWithFiles>();
  for (const name of names) {
    const id = name.slice(0, -3);
    if (!AGENT_ID_RE.test(id)) {
      warn(`agents: skipped file with invalid id`);
      continue;
    }
    try {
      const file = path.join(dir, name);
      if ((await stat(file)).size > AGENT_LIMITS.maxAgentFileBytes) throw new Error("agent file too large");
      const parsed = parseAgentFile(id, await readFile(file, "utf8"));
      out.set(id, { ...parsed, knowledgeFiles: await listKnowledgeFiles(root, id) });
    } catch (err) {
      warn(`agents: skipped ${id}: ${err instanceof Error ? err.message.slice(0, 120) : "invalid"}`);
    }
  }
  return out;
}

/** Repo-relative text files under knowledge/<id>/, sorted, skipping dotfiles and dependency/output dirs. */
export async function listKnowledgeFiles(root: string, id: string): Promise<string[]> {
  if (!AGENT_ID_RE.test(id)) return [];
  const base = path.join(root, "knowledge", id);
  const found: string[] = [];
  async function walk(rel: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(path.join(base, rel), { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      if (e.name.startsWith(".")) continue;
      const childRel = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!KNOWLEDGE_SKIP_DIRS.has(e.name)) await walk(childRel);
      } else if (e.isFile() && KNOWLEDGE_TEXT_EXT.has(path.extname(e.name).toLowerCase())) {
        const rel = `knowledge/${id}/${childRel}`;
        if (KNOWLEDGE_PATH_RE.test(rel)) found.push(rel);
      }
      if (found.length >= AGENT_LIMITS.maxKnowledgeFiles) return;
    }
  }
  await walk("");
  return found.slice(0, AGENT_LIMITS.maxKnowledgeFiles);
}

function toCard(a: ParsedAgentWithFiles): AgentCard {
  return { ...a.card, skills: [...a.card.skills], knowledgeFiles: [...a.knowledgeFiles] };
}

/** Public agent list for GET /api/console/agents. Contains no prompt, skill or knowledge text. */
export async function listAgentCards(opts?: AgentSourceOptions): Promise<AgentCard[]> {
  return [...(await loadAll(opts)).values()].map(toCard);
}

/**
 * SERVER ONLY. Full prompt material for one agent: body, preloaded skill bodies and knowledge text,
 * each capped. Returns null for unknown or malformed ids (callers answer 404 `unknown_agent`).
 */
export async function loadAgentForChat(id: string, opts?: AgentSourceOptions): Promise<AgentPrompt | null> {
  if (typeof id !== "string" || !AGENT_ID_RE.test(id)) return null;
  const agent = (await loadAll(opts)).get(id);
  if (!agent) return null;
  const root = rootOf(opts);
  let truncated = false;

  const skills: AgentPrompt["skills"] = [];
  let skillBytes = 0;
  for (const name of agent.card.skills) {
    const text = await readCapped(path.join(root, ".claude", "skills", name, "SKILL.md"), AGENT_LIMITS.maxSkillFileBytes);
    if (text === null) continue;
    let bodyText: string;
    try {
      bodyText = parseFrontmatter(text.text).body.trim();
    } catch {
      continue;
    }
    const size = Buffer.byteLength(bodyText);
    if (text.cut || skillBytes + size > AGENT_LIMITS.maxSkillsBytes) {
      truncated = true;
      if (skillBytes + size > AGENT_LIMITS.maxSkillsBytes) continue;
    }
    skillBytes += size;
    skills.push({ name, text: bodyText });
  }

  const knowledge: AgentPrompt["knowledge"] = [];
  let knowledgeBytes = 0;
  for (const rel of agent.knowledgeFiles) {
    const text = await readCapped(path.join(root, rel), AGENT_LIMITS.maxKnowledgeFileBytes);
    if (text === null) continue;
    const size = Buffer.byteLength(text.text);
    if (knowledgeBytes + size > AGENT_LIMITS.maxKnowledgeBytes) {
      truncated = true;
      continue;
    }
    if (text.cut) truncated = true;
    knowledgeBytes += size;
    knowledge.push({ path: rel, text: text.text });
  }

  return { card: toCard(agent), apiModel: agent.apiModel, systemPrompt: agent.body, skills, knowledge, truncated };
}

async function readCapped(file: string, maxBytes: number): Promise<{ text: string; cut: boolean } | null> {
  try {
    const buf = await readFile(file);
    if (buf.byteLength <= maxBytes) return { text: buf.toString("utf8"), cut: false };
    // Cut on a character boundary and say so, so the model knows the file continues.
    const text = buf.subarray(0, maxBytes).toString("utf8").replace(/�+$/, "");
    return { text: `${text}\n[… file truncated at ${maxBytes} bytes]`, cut: true };
  } catch {
    return null;
  }
}

// ---------- staged release kill switch (lead decision, Wave 3) ----------
/**
 * Marker header on the "console is switched off" response. The contract has no `console_disabled` code yet,
 * so the body uses `upstream_unavailable` and the UI tells the states apart by this header.
 */
export const CONSOLE_STATE_HEADER = "x-pb-console-state";

/** Every console function answers only when CONSOLE_ENABLED is exactly "true" (checked before auth or any I/O). */
export function consoleEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CONSOLE_ENABLED === "true";
}

/**
 * Second switch (Vera C-1b): Approve commits only when CONSOLE_APPROVE_ENABLED is exactly "true". Checked first
 * in the approve route (after consoleEnabled), before auth, Blobs or GitHub. Chat, proposals and Reject still work.
 */
export function approveEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.CONSOLE_APPROVE_ENABLED === "true";
}

export type ConsoleDisabledState = "disabled" | "approve-disabled";

export function consoleDisabledResponse(state: ConsoleDisabledState = "disabled"): Response {
  const message = state === "approve-disabled" ? "Approve isn't switched on yet." : "The Agents page isn't switched on yet.";
  return new Response(
    JSON.stringify({ error: { code: "upstream_unavailable", message } }),
    {
      status: 502,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        [CONSOLE_STATE_HEADER]: state,
      },
    },
  );
}
