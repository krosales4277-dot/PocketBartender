// /api/console/* contracts. Every route needs super_admin (D7). State-changing routes also need the
// request checks (Sec-Fetch-Site same-origin when sent, Origin = site, header x-pb-console: 1); Approve
// also needs a sign-in in the last 5 minutes (D8 #7). ADR: docs/adr/0002-full-app.md.
//
// No model IDs appear in any contract and no request accepts a model: the server maps the agent's
// frontmatter alias through netlify/functions/_shared/models.ts. The browser only sees the alias and a
// display label. v1 has no background jobs (D8 follow-up): long work is streamed chat with `continue`.
import { z } from "zod";
import { SafeId, Timestamp, Version } from "./common";
import { ApiError, ErrorFlags } from "./errors";

/** Header every state-changing console request sends (CSRF check, with Origin). */
export const CONSOLE_HEADER = { name: "x-pb-console", value: "1" } as const;

export const AgentId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Invalid agent id.");
/** Proposal ids are SafeIds made of letters, digits, `_` and `-` (no `:`), e.g. "p-20261128-7f3c9a". */
export const ProposalId = SafeId;

// ---- GET /api/console/agents ---------------------------------------------------------------------
/** Frontmatter `model` aliases. Aliases, not model IDs: the IDs live only in _shared/models.ts. */
export const MODEL_ALIASES = ["opus", "sonnet", "haiku", "fable"] as const;
export const ModelAlias = z.enum(MODEL_ALIASES);
export type ModelAlias = z.infer<typeof ModelAlias>;

/** Agent colours allowed in frontmatter; anything else is shown as null. */
export const AGENT_COLORS = ["red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"] as const;
export const AgentColor = z.enum(AGENT_COLORS);

/** Anything shaped like an API model ID (the "claude", a family word, a version digit). Keeps IDs out of responses. */
export const MODEL_ID_PATTERN = /claude-[a-z]+-\d/i;

/** Safe for the browser: no system prompt, no skill or knowledge text, no model ID. */
export const AgentCard = z.object({
  id: AgentId,
  /** First name, e.g. "Ines". */
  firstName: z.string().min(1).max(40),
  /** What the agent does (description without the leading "Name, "). */
  role: z.string().min(1).max(1000),
  modelAlias: ModelAlias,
  /** Display label only, e.g. "Claude Opus 5.5". Never an API model ID. */
  modelLabel: z.string().min(1).max(60).refine((s) => !MODEL_ID_PATTERN.test(s), "Label must not be a model ID."),
  color: AgentColor.nullable(),
  /** First paragraph under `## Personality`. */
  personality: z.string().max(2000),
  /** Skill names from frontmatter. */
  skills: z.array(z.string().regex(/^[a-z0-9][a-z0-9:-]{0,79}$/)).max(40),
  /** Repo-relative paths under knowledge/<id>/ (paths only, never contents). */
  knowledgeFiles: z.array(z.string().regex(/^knowledge\/[A-Za-z0-9._/-]{1,200}$/)).max(60),
});
export type AgentCard = z.infer<typeof AgentCard>;
export const AgentsResponse = z.object({ version: Version, agents: z.array(AgentCard).max(50) });
export type AgentsResponse = z.infer<typeof AgentsResponse>;

// ---- POST /api/console/chat (streaming, ≤ 60 s) --------------------------------------------------
export const MAX_CHAT_MESSAGES = 40;
/** Per message, UTF-8 bytes. */
export const MAX_CHAT_MESSAGE_BYTES = 32 * 1024;
/** Whole history, UTF-8 bytes. */
export const MAX_CHAT_HISTORY_BYTES = 160 * 1024;
/** Marker on the Zod issue for a size/count limit, so the function answers 400 `history_too_long`. */
export const HISTORY_TOO_LONG = "history_too_long" as const;

const utf8 = new TextEncoder();
export function utf8Bytes(s: string): number {
  return utf8.encode(s).length;
}

/** Text only: no tool_use, tool_result, image, document or system blocks from the client. */
export const ChatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1),
}).strict();
export type ChatMessage = z.infer<typeof ChatMessage>;

/**
 * History lives in the browser; it sends the whole (trimmed) history each turn. Roles alternate,
 * starting and ending with the user. No `model`, `system` or `max_tokens` key is accepted.
 */
export const ChatRequest = z.object({
  agent: AgentId,
  messages: z.array(ChatMessage).min(1),
}).strict().superRefine((r, ctx) => {
  const msgs = r.messages;
  msgs.forEach((m, i) => {
    const want = i % 2 === 0 ? "user" : "assistant";
    if (m.role !== want) ctx.addIssue({ code: "custom", path: ["messages", i, "role"], message: "Roles must alternate, starting with user." });
  });
  if (msgs[msgs.length - 1]?.role !== "user") ctx.addIssue({ code: "custom", path: ["messages"], message: "The last message must be the user's." });

  const tooLong = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: "custom", path, message, params: { apiCode: HISTORY_TOO_LONG } });
  if (msgs.length > MAX_CHAT_MESSAGES) tooLong(`At most ${MAX_CHAT_MESSAGES} messages.`, ["messages"]);
  let total = 0;
  msgs.forEach((m, i) => {
    const b = utf8Bytes(m.content);
    total += b;
    if (b > MAX_CHAT_MESSAGE_BYTES) tooLong("Message too long.", ["messages", i, "content"]);
  });
  if (total > MAX_CHAT_HISTORY_BYTES) tooLong("Conversation too long.", ["messages"]);
});
export type ChatRequest = z.infer<typeof ChatRequest>;

/**
 * Function side: validate a chat body. A count or size limit → `history_too_long` (400); anything else
 * → `bad_request` (400). Size limits win, so the browser knows trimming will help.
 */
export function parseChatRequest(body: unknown):
  | { ok: true; data: ChatRequest }
  | { ok: false; code: "bad_request" | typeof HISTORY_TOO_LONG } {
  const r = ChatRequest.safeParse(body);
  if (r.success) return { ok: true, data: r.data };
  const tooLong = r.error.issues.some((i) => i.code === "custom" && (i as { params?: { apiCode?: string } }).params?.apiCode === HISTORY_TOO_LONG);
  return { ok: false, code: tooLong ? HISTORY_TOO_LONG : "bad_request" };
}

/**
 * Response: `text/event-stream`, one `data: <json>\n\n` frame per event (an `event:` line is allowed and
 * ignored). Order: `start` first; then any of `text`, `tool`, `proposal`; then exactly one of `continue`
 * (stopped near the 60 s limit: the browser sends the history again to go on), `done` or `error`.
 */
export const ChatEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), version: Version }),
  z.object({ type: z.literal("text"), text: z.string().max(20_000) }),
  z.object({
    type: z.literal("tool"),
    /** Tool name, e.g. "read_file", "list_files", "propose_change". */
    name: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    status: z.enum(["running", "done", "error"]),
    /** Human line for the UI, e.g. "Reading src/lib/match.ts". */
    label: z.string().max(200),
  }),
  z.object({ type: z.literal("proposal"), proposalId: ProposalId }),
  z.object({ type: z.literal("continue") }),
  z.object({ type: z.literal("done") }),
  z.object({ type: z.literal("error"), error: ApiError.shape.error }),
]);
export type ChatEvent = z.infer<typeof ChatEvent>;

/** Function side: one SSE frame. JSON never contains a raw newline, so one `data:` line is enough. */
export function sseFrame(event: ChatEvent): string {
  return `data: ${JSON.stringify(event)}\n\n`;
}

/** Browser side: parse one frame's data line(s); null if it isn't a valid event. */
export function parseSseFrame(frame: string): ChatEvent | null {
  const data = frame.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trimStart()).join("\n");
  if (!data) return null;
  try {
    const parsed = ChatEvent.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

// ---- GET /api/console/proposals  ·  GET /api/console/proposals/:id -------------------------------
export const MAX_PROPOSAL_FILES = 10;
export const MAX_PROPOSAL_FILE_BYTES = 200 * 1024;
export const MAX_PROPOSAL_SUMMARY_CHARS = 500;

export const ProposalStatus = z.enum(["pending", "approving", "committed", "rejected", "conflict", "error"]);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

export const CommitSha = z.string().regex(/^[0-9a-f]{40}$/);
export const CommitUrl = z.string().regex(/^https:\/\/github\.com\//);

export const ProposalSummary = z.object({
  id: ProposalId,
  agent: AgentId,
  summary: z.string().min(1).max(MAX_PROPOSAL_SUMMARY_CHARS),
  status: ProposalStatus,
  createdAt: Timestamp,
  paths: z.array(z.string().max(200)).max(MAX_PROPOSAL_FILES),
});
export const ProposalsResponse = z.object({ version: Version, proposals: z.array(ProposalSummary).max(100) });
export type ProposalsResponse = z.infer<typeof ProposalsResponse>;

/**
 * One file in the response. For `delete`, `content` is null here, but the stored Blobs record OMITS
 * `content` for deletes (it never stores a null or empty file body that could be committed by mistake).
 */
export const ProposalFile = z.object({
  path: z.string().min(1).max(200),
  action: z.enum(["create", "update", "delete"]),
  /** New content; null for delete. */
  content: z.string().max(MAX_PROPOSAL_FILE_BYTES).nullable(),
  /** Content on main at proposal time (null for create), so the browser renders the diff. */
  baseContent: z.string().max(MAX_PROPOSAL_FILE_BYTES).nullable(),
}).refine((f) => (f.action === "delete") === (f.content === null), { message: "content is null exactly for delete", path: ["content"] })
  .refine((f) => (f.action === "create") === (f.baseContent === null), { message: "baseContent is null exactly for create", path: ["baseContent"] });
export type ProposalFile = z.infer<typeof ProposalFile>;

export const ProposalDetail = ProposalSummary.extend({
  files: z.array(ProposalFile).min(1).max(MAX_PROPOSAL_FILES),
  /** Content-check flags shown next to the diff (e.g. "src/x.ts: mentions process.env"). */
  flags: ErrorFlags,
  commitSha: CommitSha.nullable(),
  commitUrl: CommitUrl.nullable(),
});
export const ProposalResponse = z.object({ version: Version, proposal: ProposalDetail });
export type ProposalResponse = z.infer<typeof ProposalResponse>;

// ---- POST /api/console/proposals/:id/approve  ·  POST /api/console/proposals/:id/reject ----------
/**
 * Empty JSON body `{}`; the id is in the path. Approve outcomes (idempotent):
 *   200 committed   – also when it was ALREADY committed: same commitSha, no second commit
 *   401 reauth_required – last sign-in older than 5 minutes
 *   409 approve_in_progress – status is `approving` (another Approve is running)
 *   409 conflict    – main moved under a touched file (base SHA check); status becomes `conflict`
 *   409 already_decided – the proposal was rejected
 *   422 path_denied | content_flagged – approve-time recheck failed; reasons in `error.flags`
 * Reject: 200 rejected (also when already rejected); 409 already_decided if committed or approving.
 */
export const DecisionRequest = z.object({}).strict();
export const DecisionResponse = z.object({
  version: Version,
  proposal: z.object({
    id: ProposalId,
    status: z.enum(["committed", "rejected"]),
    commitSha: CommitSha.nullable(),
    commitUrl: CommitUrl.nullable(),
  }),
});
export type DecisionResponse = z.infer<typeof DecisionResponse>;
