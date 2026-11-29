// POST /api/console/chat: stream one agent's reply (SSE ChatEvents, ≤ 60 s; `continue` near 50 s).
// Order (threat model §7): requireConsoleWrite FIRST (request checks + token + super_admin) → body ≤ limits
// (parseChatRequest; never trimmed here) → agent from .claude/agents (unknown → 404) → DAILY_TOKEN_BUDGET
// (fail closed) → per-user daily message counter → reserve the first call → open the stream.
// Every error before the stream opens is JSON `{ error }`. Tools run in this function:
//   read_file       read allow-list, ≤ 1 MB, UTF-8 text, GITHUB_TOKEN contents read (D8 #9)
//   propose_change  checkProposal + content flags, base SHAs from main, stored as a pending proposal
// Nothing here writes to GitHub. Never logs bodies, tokens, prompts or file contents.
import type Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { z } from "zod";
import { parseChatRequest } from "../../src/shared/contracts/console";
import { ERROR_STATUS, errorBody, type ErrorCode } from "../../src/shared/contracts/errors";
import { consoleDisabledResponse, consoleEnabled, loadAgentForChat, type AgentSourceOptions } from "./_shared/agents";
import { authErrorResponse, requireConsoleWrite, type ConsoleWriteOptions } from "./_shared/auth";
import {
  BudgetError, budgetErrorMessage, budgetErrorResponse, budgetsStore, countUserCall, readDailyBudget, reserveTokens, settleTokens,
  tokensFromUsage, type BudgetStore, type Reservation,
} from "./_shared/budget";
import {
  CHAT_SETTINGS, CHAT_SOFT_LIMIT_MS, ClaudeNotConfiguredError, buildChatRequest, chatSseResponse, createAnthropicClient, estimateInputTokens,
  isReadAllowed, mapClaudeError, runChatLoop, toMessageParams, type ToolRun,
} from "./_shared/claude";
import { GitHubError, createGitHubClient, getBranchHead, githubConfigFromEnv, readRepoFile, type GitHubConfig } from "./_shared/github";
import { ProposalStoreError, proposalsStore, proposeChange, type ProposalStore } from "./_shared/proposals";

// No rateLimit: the Free plan's two rules are /api/vision and /api/drinks/* (D3, D8 #5). Blobs counters instead.
export const config: Config = { path: "/api/console/chat", method: ["POST"] };

const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };
/** 160 KB history + JSON overhead. Anything larger can't be a valid request. */
const MAX_BODY_BYTES = 256 * 1024;

export type ChatDeps = {
  env: Record<string, string | undefined>;
  auth: ConsoleWriteOptions;
  agents: AgentSourceOptions;
  budgets: () => BudgetStore;
  proposals: () => ProposalStore;
  /** Test transports; production uses the global fetch with the fixed API bases. */
  anthropicFetch?: typeof fetch;
  githubFetch?: typeof fetch;
  now: () => number;
  log: (m: string) => void;
};

const realDeps = (): ChatDeps => ({
  env: process.env,
  auth: {},
  agents: {},
  budgets: budgetsStore,
  proposals: proposalsStore,
  now: Date.now,
  log: (m) => console.error(m),
});

function error(code: ErrorCode, message: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(errorBody(code, message)), { status: ERROR_STATUS[code], headers: { ...JSON_HEADERS, ...extra } });
}

const ReadFileInput = z.object({ path: z.string() }).strict();

export function toolLabel(name: string, input: unknown): string {
  const o = (input ?? {}) as { path?: unknown; files?: unknown };
  if (name === "read_file") return typeof o.path === "string" && isReadAllowed(o.path) ? `Reading ${o.path}` : "Reading a file";
  if (name === "propose_change") {
    const n = Array.isArray(o.files) ? o.files.length : 0;
    return `Preparing a proposal (${n} file${n === 1 ? "" : "s"})`;
  }
  return "Running a tool";
}

export async function handle(req: Request, deps: ChatDeps = realDeps()): Promise<Response> {
  const started = deps.now();
  // Kill switch first: before auth and before any Claude, GitHub or Blobs call (staged release).
  if (!consoleEnabled(deps.env)) return consoleDisabledResponse();
  let auth;
  try {
    auth = await requireConsoleWrite(req, { ...deps.auth, env: deps.auth.env ?? deps.env });
  } catch (e) {
    return authErrorResponse(e);
  }

  // ---- body ----
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return error("payload_too_large", "That request is too large.");
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return error("bad_request", "Couldn't read the request.");
  }
  if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return error("history_too_long", "This conversation is too long. Remove older messages and try again.");
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    return error("bad_request", "The request isn't valid JSON.");
  }
  const parsed = parseChatRequest(json);
  if (!parsed.ok) {
    return parsed.code === "history_too_long"
      ? error("history_too_long", "This conversation is too long. Remove older messages and try again.")
      : error("bad_request", "That request isn't in the expected format.");
  }
  const { agent: agentId, messages } = parsed.data;

  // ---- agent, budget, client ----
  const agent = await loadAgentForChat(agentId, deps.agents);
  if (!agent) return error("not_found", "We couldn't find that agent.");
  const budgets = deps.budgets();
  let reservation: Reservation;
  let client: Anthropic;
  try {
    readDailyBudget(deps.env);
    client = createAnthropicClient(deps.env, deps.anthropicFetch);
    await countUserCall(budgets, { kind: "messages", sub: auth.sub, now: new Date(deps.now()) });
    const first = buildChatRequest(agent, toMessageParams(messages));
    reservation = await reserveTokens(budgets, { route: "console", tokens: estimateInputTokens(first) + CHAT_SETTINGS.maxTokens, env: deps.env, now: new Date(deps.now()) });
  } catch (err) {
    if (err instanceof BudgetError) return budgetErrorResponse(err);
    if (err instanceof ClaudeNotConfiguredError) deps.log("console-chat: ANTHROPIC_API_KEY missing");
    const e = mapClaudeError(err);
    return error(e.code, e.message, e.retryAfterSec ? { "retry-after": String(e.retryAfterSec) } : {});
  }

  // GitHub is optional for chat: without it, the tools answer with an error the model can explain.
  let gh: { cfg: GitHubConfig; client: ReturnType<typeof createGitHubClient> } | null = null;
  try {
    const cfg = githubConfigFromEnv(deps.env);
    gh = { cfg, client: createGitHubClient(cfg, deps.githubFetch ?? fetch) };
  } catch {
    gh = null;
  }
  const store = deps.proposals();

  return chatSseResponse(async (emit, signal) => {
    let firstReservation: Reservation | null = reservation;

    const runTool = async (name: string, input: unknown): Promise<ToolRun> => {
      if (!gh) return { isError: true, content: "Repository access isn't set up on this site, so files can't be read or proposed." };
      try {
        if (name === "read_file") {
          const p = ReadFileInput.safeParse(input);
          if (!p.success) return { isError: true, content: JSON.stringify({ INVALID_JSON: JSON.stringify(input ?? null).slice(0, 500) }) };
          if (!isReadAllowed(p.data.path)) return { isError: true, content: "That path isn't readable from the console. Allowed: src/, public/, tests/, docs/, index.html, README.md, package.json." };
          const f = await readRepoFile(gh.client, p.data.path, gh.cfg.branch);
          switch (f.kind) {
            case "text": return { isError: false, content: f.text.length ? f.text : "(empty file)" };
            case "missing": return { isError: true, content: `${p.data.path} doesn't exist on ${gh.cfg.branch}.` };
            case "not_a_file": return { isError: true, content: `${p.data.path} is a folder, not a file.` };
            case "too_large": return { isError: true, content: `${p.data.path} is larger than 1 MB and can't be read here.` };
            case "binary": return { isError: true, content: `${p.data.path} isn't a UTF-8 text file.` };
          }
        }
        if (name === "propose_change") {
          const head = await getBranchHead(gh.client, gh.cfg.branch);
          const client2 = gh.client;
          const result = await proposeChange(input, {
            store,
            sub: auth.sub,
            agent: agent.card.id,
            head,
            readBase: (path) => readRepoFile(client2, path, head),
            countProposal: async () => {
              await countUserCall(budgets, { kind: "proposals", sub: auth.sub, now: new Date(deps.now()) });
            },
          });
          if (!result.ok) return { isError: true, content: `Proposal refused:\n- ${result.reasons.join("\n- ")}` };
          emit({ type: "proposal", proposalId: result.id });
          return { isError: false, content: `Stored as pending proposal ${result.id}. The lead reviews the diff and approves or rejects it; nothing is committed until then.` };
        }
        return { isError: true, content: `Unknown tool ${name.slice(0, 40)}.` };
      } catch (err) {
        if (err instanceof BudgetError) return { isError: true, content: budgetErrorMessage(err) };
        if (err instanceof GitHubError) {
          deps.log(`console-chat tool ${name}: ${err.logDetail}`);
          return { isError: true, content: "The repository couldn't be reached right now. Try again later." };
        }
        if (err instanceof ProposalStoreError) {
          deps.log(`console-chat tool ${name}: proposal store ${err.message}`);
          return { isError: true, content: "The proposal couldn't be saved. Try again." };
        }
        deps.log(`console-chat tool ${name}: ${err instanceof Error ? err.name : "unknown"}`);
        return { isError: true, content: "The tool failed. Try again." };
      }
    };

    await runChatLoop({
      client,
      agent,
      messages: toMessageParams(messages),
      emit,
      signal,
      softDeadline: started + CHAT_SOFT_LIMIT_MS,
      now: deps.now,
      log: deps.log,
      toolLabel,
      runTool,
      reserve: async (estimate) => {
        let r: Reservation;
        if (firstReservation) {
          r = firstReservation;
          firstReservation = null;
        } else {
          try {
            r = await reserveTokens(budgets, { route: "console", tokens: estimate, env: deps.env, now: new Date(deps.now()) });
          } catch (err) {
            if (err instanceof BudgetError) return { ok: false, error: { code: err.code, message: budgetErrorMessage(err) } };
            return { ok: false, error: { code: "budget_not_configured", message: "The usage budget can't be checked right now." } };
          }
        }
        return {
          ok: true,
          settle: async (usage) => {
            const ok = await settleTokens(budgets, r, usage ? tokensFromUsage(usage) : undefined);
            if (!ok) deps.log("console-chat: budget settle failed");
          },
        };
      },
    });
  }, deps.log);
}

export default (req: Request): Promise<Response> => handle(req);
