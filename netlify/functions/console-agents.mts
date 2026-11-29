// GET /api/console/agents: the Agents list (super_admin only, D7). Cards only: name, role, model label,
// personality, skill names, knowledge file PATHS. Never a system prompt, skill text, knowledge text or model ID.
import type { Config } from "@netlify/functions";
import { AgentCard, AgentsResponse } from "../../src/shared/contracts/console";
import { ERROR_STATUS, errorBody, type ErrorCode } from "../../src/shared/contracts/errors";
import { consoleDisabledResponse, consoleEnabled, listAgentCards, type AgentSourceOptions } from "./_shared/agents";
import { authErrorResponse, requireSuperAdmin, type GuardOptions } from "./_shared/auth";

// No rateLimit: the Free plan's two rules are /api/vision and /api/drinks/* (D3, D8 #5).
export const config: Config = { path: "/api/console/agents", method: ["GET"] };

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

export type AgentsDeps = { env: Record<string, string | undefined>; auth: GuardOptions; agents: AgentSourceOptions; log: (m: string) => void };
const realDeps = (): AgentsDeps => ({ env: process.env, auth: {}, agents: {}, log: (m) => console.error(m) });

function error(code: ErrorCode, message: string): Response {
  return new Response(JSON.stringify(errorBody(code, message)), { status: ERROR_STATUS[code], headers: HEADERS });
}

export async function handle(req: Request, deps: AgentsDeps = realDeps()): Promise<Response> {
  // Kill switch first: before auth and before any I/O (staged release).
  if (!consoleEnabled(deps.env)) return consoleDisabledResponse();
  if (req.method !== "GET") return error("method_not_allowed", "Use GET.");
  try {
    await requireSuperAdmin(req, deps.auth);
  } catch (e) {
    return authErrorResponse(e);
  }
  try {
    const cards = (await listAgentCards(deps.agents)).flatMap((c) => {
      const parsed = AgentCard.safeParse(c);
      if (!parsed.success) deps.log(`console-agents: dropped card ${c.id}`);
      return parsed.success ? [parsed.data] : [];
    });
    const body = AgentsResponse.parse({ version: 1, agents: cards.slice(0, 50) });
    return new Response(JSON.stringify(body), { status: 200, headers: HEADERS });
  } catch (err) {
    deps.log(`console-agents failed: ${err instanceof Error ? err.name : "unknown"}`);
    return error("internal", "Couldn't load the agents. Please try again.");
  }
}

export default (req: Request): Promise<Response> => handle(req);
