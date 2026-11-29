// Proposals: list, detail (with base content for the diff), Approve (commits to main, D4) and Reject.
//   GET  /api/console/proposals              requireSuperAdmin
//   GET  /api/console/proposals/:id          requireSuperAdmin
//   POST /api/console/proposals/:id/approve  CONSOLE_APPROVE_ENABLED=true, then requireRecentSuperAdmin (request checks + sign-in ≤ 5 min)
//   POST /api/console/proposals/:id/reject   requireConsoleWrite
// Approve runs the state machine in _shared/proposals.ts: pending → approving (etag) → re-read → checkProposal
// again on the stored bytes → base-SHA conflict check → one atomic commit → committed. Idempotent (ADR 0002 §3).
// Only the commit SHA and URL ever reach the browser.
import type { Config } from "@netlify/functions";
import { SafeId } from "../../src/shared/contracts/common";
import { DecisionRequest, DecisionResponse, ProposalResponse, ProposalsResponse } from "../../src/shared/contracts/console";
import { ERROR_STATUS, errorBody, type ErrorCode } from "../../src/shared/contracts/errors";
import { approveEnabled, consoleDisabledResponse, consoleEnabled } from "./_shared/agents";
import {
  authErrorResponse, requireConsoleWrite, requireRecentSuperAdmin, requireSuperAdmin, type RecentOptions,
} from "./_shared/auth";
import { GitHubError, commitFiles, githubConfigFromEnv } from "./_shared/github";
import {
  ProposalStoreError, approveProposal, listProposals, loadProposal, proposalsStore, rejectProposal, toDetail, toSummary,
  type DecisionOutcome, type ProposalStore,
} from "./_shared/proposals";

// No rateLimit: the Free plan's two rules are /api/vision and /api/drinks/* (D3, D8 #5).
export const config: Config = { path: ["/api/console/proposals", "/api/console/proposals/*"], method: ["GET", "POST"] };

const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" };

export type ProposalsDeps = {
  env: Record<string, string | undefined>;
  auth: RecentOptions;
  store: () => ProposalStore;
  githubFetch?: typeof fetch;
  now: () => Date;
  log: (m: string) => void;
};

const realDeps = (): ProposalsDeps => ({
  env: process.env,
  auth: {},
  store: proposalsStore,
  now: () => new Date(),
  log: (m) => console.error(m),
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: HEADERS });
}
function error(code: ErrorCode, message: string, flags?: readonly string[]): Response {
  return json(ERROR_STATUS[code], errorBody(code, message, flags));
}

type Route =
  | { kind: "list" }
  | { kind: "detail"; id: string }
  | { kind: "approve"; id: string }
  | { kind: "reject"; id: string }
  | { kind: "none" };

export function route(method: string, pathname: string): Route {
  const m = /^\/api\/console\/proposals(?:\/([^/]+))?(?:\/(approve|reject))?\/?$/.exec(pathname);
  if (!m) return { kind: "none" };
  const [, id, action] = m;
  if (id !== undefined && !SafeId.safeParse(id).success) return { kind: "none" };
  if (method === "GET" && id === undefined && action === undefined) return { kind: "list" };
  if (method === "GET" && id !== undefined && action === undefined) return { kind: "detail", id };
  if (method === "POST" && id !== undefined && action === "approve") return { kind: "approve", id };
  if (method === "POST" && id !== undefined && action === "reject") return { kind: "reject", id };
  return { kind: "none" };
}

/** Body must be `{}` (DecisionRequest); an empty body counts as `{}`. */
async function readDecisionBody(req: Request): Promise<boolean> {
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return false;
  }
  if (raw.length > 1024) return false;
  if (raw.trim() === "") return true;
  try {
    return DecisionRequest.safeParse(JSON.parse(raw)).success;
  } catch {
    return false;
  }
}

function decisionResponse(o: DecisionOutcome): Response {
  if (!o.ok) return error(o.code, o.message, o.flags);
  const r = o.record;
  const body = DecisionResponse.parse({
    version: 1,
    proposal: { id: r.id, status: r.status === "committed" ? "committed" : "rejected", commitSha: r.commitSha, commitUrl: r.commitUrl },
  });
  return json(200, body);
}

export async function handle(req: Request, deps: ProposalsDeps = realDeps()): Promise<Response> {
  // Kill switch first: before auth and before any GitHub or Blobs call (staged release).
  if (!consoleEnabled(deps.env)) return consoleDisabledResponse();
  const r = route(req.method, new URL(req.url).pathname);
  if (r.kind === "none") return error("not_found", "Not found.");
  const authOpts = { ...deps.auth, env: deps.auth.env ?? deps.env };

  try {
    if (r.kind === "list") {
      try {
        await requireSuperAdmin(req, authOpts);
      } catch (e) {
        return authErrorResponse(e);
      }
      const records = await listProposals(deps.store());
      return json(200, ProposalsResponse.parse({ version: 1, proposals: records.map(toSummary) }));
    }

    if (r.kind === "detail") {
      try {
        await requireSuperAdmin(req, authOpts);
      } catch (e) {
        return authErrorResponse(e);
      }
      const loaded = await loadProposal(deps.store(), r.id);
      if (!loaded) return error("not_found", "We couldn't find that proposal.");
      return json(200, ProposalResponse.parse({ version: 1, proposal: toDetail(loaded.record) }));
    }

    if (r.kind === "approve") {
      // Second switch (C-1b): before auth, Blobs or GitHub. Reject stays available.
      if (!approveEnabled(deps.env)) return consoleDisabledResponse("approve-disabled");
      let auth;
      try {
        auth = await requireRecentSuperAdmin(req, authOpts);
      } catch (e) {
        return authErrorResponse(e);
      }
      if (!(await readDecisionBody(req))) return error("bad_request", "Approve takes an empty JSON body.");
      // Check the GitHub config BEFORE any state change, so a missing token never strands a proposal.
      let cfg;
      try {
        cfg = githubConfigFromEnv(deps.env);
      } catch (err) {
        deps.log(`approve: ${err instanceof GitHubError ? err.logDetail : "github config"}`);
        return error("upstream_unavailable", "Publishing isn't set up on this site yet. Nothing was changed.");
      }
      const outcome = await approveProposal(r.id, {
        store: deps.store(),
        sub: auth.sub,
        now: deps.now,
        log: deps.log,
        commit: (input) => commitFiles(cfg, input, deps.githubFetch ?? fetch),
      });
      return decisionResponse(outcome);
    }

    // reject
    let auth;
    try {
      auth = await requireConsoleWrite(req, authOpts);
    } catch (e) {
      return authErrorResponse(e);
    }
    if (!(await readDecisionBody(req))) return error("bad_request", "Reject takes an empty JSON body.");
    return decisionResponse(await rejectProposal(r.id, { store: deps.store(), sub: auth.sub, now: deps.now }));
  } catch (err) {
    deps.log(`console-proposals failed: ${err instanceof ProposalStoreError ? `store ${err.message}` : err instanceof Error ? err.name : "unknown"}`);
    return error("internal", "Something went wrong. Please try again.");
  }
}

export default (req: Request): Promise<Response> => handle(req);
