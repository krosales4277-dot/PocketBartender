// /api/console/* contracts. Every route needs super_admin (D7). State-changing routes also need the
// request checks (Sec-Fetch-Site same-origin when sent, Origin = site, header x-pb-console: 1); Approve
// also needs a sign-in in the last 5 minutes (D8 #7). No model names or ids appear in any contract:
// the model is chosen server-side from the allow-list map (netlify/functions/_shared/models.ts).
import { z } from "zod";
import { SafeId, Timestamp, Version } from "./common";
import { ApiError } from "./errors";

/** Header every state-changing console request sends (CSRF check, with Origin). */
export const CONSOLE_HEADER = { name: "x-pb-console", value: "1" } as const;

export const AgentId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "Invalid agent id.");

// ---- GET /api/console/agents ---------------------------------------------------------------------
export const AgentSummary = z.object({
  id: AgentId,
  /** First name from the agent file, e.g. "Ines". */
  name: z.string().min(1).max(40),
  description: z.string().max(1000),
  color: z.string().max(20).nullable(),
});
export const AgentsResponse = z.object({ version: Version, agents: z.array(AgentSummary).max(50) });
export type AgentsResponse = z.infer<typeof AgentsResponse>;

// ---- POST /api/console/chat (streaming, ≤ 60 s) --------------------------------------------------
export const MAX_CHAT_MESSAGES = 40;
export const MAX_CHAT_MESSAGE_CHARS = 8000;

export const ChatMessage = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAX_CHAT_MESSAGE_CHARS),
}).strict();

/** History lives in the browser; it sends the trimmed history each turn. First and last turn are the user's. */
export const ChatRequest = z.object({
  agent: AgentId,
  messages: z.array(ChatMessage).min(1).max(MAX_CHAT_MESSAGES),
}).strict().refine(
  (r) => r.messages[0]?.role === "user" && r.messages[r.messages.length - 1]?.role === "user",
  { message: "Conversation must start and end with a user message.", path: ["messages"] },
);
export type ChatRequest = z.infer<typeof ChatRequest>;

/**
 * Response: `text/event-stream`, one `data: <json>\n\n` frame per event. First frame is `start`.
 * `continue` = the function stopped near its 60 s limit; the browser sends the history again to go on.
 */
export const ChatEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("start"), version: Version }),
  z.object({ type: z.literal("text"), text: z.string().max(20_000) }),
  z.object({ type: z.literal("tool"), label: z.string().max(200) }),
  z.object({ type: z.literal("proposal"), proposalId: SafeId }),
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

// ---- POST /api/console/jobs  ·  GET /api/console/jobs/:id?after=<seq> ----------------------------
export const JobRequest = z.object({
  agent: AgentId,
  task: z.string().min(1).max(MAX_CHAT_MESSAGE_CHARS),
}).strict();
export type JobRequest = z.infer<typeof JobRequest>;
/** 202 Accepted. The task text stays in Blobs; only the id goes to the background function. */
export const JobCreated = z.object({ version: Version, jobId: SafeId });
export type JobCreated = z.infer<typeof JobCreated>;

export const JobStatus = z.enum(["queued", "running", "needs_continue", "done", "error"]);
export const JobEvent = z.object({
  seq: z.number().int().min(0),
  at: Timestamp,
  label: z.string().max(500),
  proposalId: SafeId.nullable(),
});
export const JobResponse = z.object({
  version: Version,
  job: z.object({
    id: SafeId,
    agent: AgentId,
    status: JobStatus,
    /** Only events with seq > `after`. */
    events: z.array(JobEvent).max(200),
    proposalIds: z.array(SafeId).max(20),
    error: ApiError.shape.error.nullable(),
  }),
});
export type JobResponse = z.infer<typeof JobResponse>;

// ---- GET /api/console/proposals  ·  GET /api/console/proposals/:id -------------------------------
export const MAX_PROPOSAL_FILES = 10;
export const MAX_PROPOSAL_FILE_BYTES = 200 * 1024;

export const ProposalStatus = z.enum(["pending", "approving", "committed", "rejected", "conflict", "error"]);
export type ProposalStatus = z.infer<typeof ProposalStatus>;

export const ProposalSummary = z.object({
  id: SafeId,
  agent: AgentId,
  summary: z.string().min(1).max(500),
  status: ProposalStatus,
  createdAt: Timestamp,
  paths: z.array(z.string().max(200)).max(MAX_PROPOSAL_FILES),
});
export const ProposalsResponse = z.object({ version: Version, proposals: z.array(ProposalSummary).max(100) });
export type ProposalsResponse = z.infer<typeof ProposalsResponse>;

export const ProposalFile = z.object({
  path: z.string().min(1).max(200),
  action: z.enum(["create", "update", "delete"]),
  /** New content (null for delete). */
  content: z.string().max(MAX_PROPOSAL_FILE_BYTES).nullable(),
  /** Content on main at proposal time (null for create), so the browser renders the diff. */
  baseContent: z.string().max(MAX_PROPOSAL_FILE_BYTES).nullable(),
});
export const ProposalDetail = ProposalSummary.extend({
  files: z.array(ProposalFile).min(1).max(MAX_PROPOSAL_FILES),
  /** Content-check flags shown next to the diff (e.g. "mentions process.env"). */
  flags: z.array(z.string().max(200)).max(20),
  commitSha: z.string().regex(/^[0-9a-f]{40}$/).nullable(),
  commitUrl: z.string().regex(/^https:\/\/github\.com\//).nullable(),
});
export const ProposalResponse = z.object({ version: Version, proposal: ProposalDetail });
export type ProposalResponse = z.infer<typeof ProposalResponse>;

// ---- POST /api/console/proposals/:id/approve  ·  POST /api/console/proposals/:id/reject ----------
/** Empty JSON body `{}`; the id is in the path. Errors: 401 reauth_required, 409 already_decided/conflict, 422 path_denied/content_flagged. */
export const DecisionRequest = z.object({}).strict();
export const DecisionResponse = z.object({
  version: Version,
  proposal: z.object({
    id: SafeId,
    status: z.enum(["committed", "rejected"]),
    commitSha: z.string().regex(/^[0-9a-f]{40}$/).nullable(),
    commitUrl: z.string().regex(/^https:\/\/github\.com\//).nullable(),
  }),
});
export type DecisionResponse = z.infer<typeof DecisionResponse>;
