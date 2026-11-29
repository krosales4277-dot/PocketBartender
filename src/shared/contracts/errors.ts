// The one error shape for every /api/* response: { error: { code, message } } with the right HTTP status.
// `message` is short, human and generic; never upstream details, tokens, env values or stack traces.
// ADR: docs/adr/0002-full-app.md §4. This file is write-denied to agents (src/shared/**, D8 #10).
import { z } from "zod";

/** Known codes and their HTTP status. Functions use these; clients branch on `code`, not on `message`. */
export const ERROR_STATUS = {
  // 400
  bad_request: 400,
  /** Console chat history over 40 messages, 32 KB per message or 160 KB in total (D8 follow-up). The browser trims oldest first. */
  history_too_long: 400,
  // 401 (auth guard)
  missing_token: 401,
  invalid_token: 401,
  token_expired: 401,
  reauth_required: 401,
  // 403
  forbidden: 403,
  no_profile: 403,
  mfa_required: 403,
  /** Console request checks failed: Sec-Fetch-Site, Origin or x-pb-console (checkConsoleRequest). */
  csrf_failed: 403,
  // 404, 405
  not_found: 404,
  method_not_allowed: 405,
  // 409
  /** Approve: main moved under a touched file since the proposal (base SHA check). */
  conflict: 409,
  /** Approve/reject on a proposal already rejected (or reject on one already committed). */
  already_decided: 409,
  /** Approve while another Approve of the same proposal is running (status `approving`). */
  approve_in_progress: 409,
  // 413, 415
  payload_too_large: 413,
  /** The model's context window is full; start a new chat. */
  context_full: 413,
  unsupported_media_type: 415,
  // 422
  photo_unreadable: 422,
  /** Approve-time allow-list recheck failed; reasons in `error.flags`. */
  path_denied: 422,
  /** Approve-time content recheck failed; reasons in `error.flags`. */
  content_flagged: 422,
  /** Claude refused (stop_reason "refusal") after the server-side fallback. */
  refusal: 422,
  /** Claude stopped at max_tokens before a usable answer. */
  max_tokens: 422,
  // 429 (send Retry-After)
  rate_limited: 429,
  /** Daily Claude budget (or the 70 % vision share, or a per-user counter) used up. Retry-After = seconds to 00:00 UTC. */
  budget_exceeded: 429,
  // 5xx
  internal: 500,
  upstream_unavailable: 502,
  auth_unavailable: 503,
  /** SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY missing or invalid: sign-in "not set up yet" (D8 follow-up). */
  auth_not_configured: 503,
  /** DAILY_TOKEN_BUDGET missing or invalid, or the budget store can't be read: fail closed (D8 follow-up). */
  budget_not_configured: 503,
  /** Claude overloaded or rate-limited upstream (529/429); send Retry-After. */
  upstream_busy: 503,
  upstream_timeout: 504,
} as const satisfies Record<string, number>;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

/**
 * Codes the shared auth guard (netlify/functions/_shared/auth.ts) may return: the require* guards and
 * checkConsoleRequest. The guard imports this list and its type from here, so the two never drift;
 * tests/unit/contracts.test.ts checks the statuses match.
 */
export const AUTH_ERROR_CODES = [
  "missing_token", "invalid_token", "token_expired", "reauth_required",
  "forbidden", "no_profile", "mfa_required", "csrf_failed",
  "auth_unavailable", "auth_not_configured",
] as const satisfies readonly ErrorCode[];
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

/** Codes that must carry a `Retry-After` header (seconds). */
export const RETRY_AFTER_CODES = ["rate_limited", "budget_exceeded", "upstream_busy"] as const satisfies readonly ErrorCode[];

/** Reasons shown next to a failed Approve (path_denied, content_flagged), e.g. "src/x.ts: mentions process.env". */
export const ErrorFlags = z.array(z.string().min(1).max(200)).max(20);

/**
 * Parsing schema. `code` is any snake_case string (not an enum) so an old installed client still
 * parses a code added later; it then falls back to its generic error state. `flags` is optional and
 * only sent with 422 path_denied / content_flagged.
 */
export const ApiError = z.object({
  error: z.object({
    code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    message: z.string().min(1).max(300),
    flags: ErrorFlags.optional(),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Build the body for a known code. Pair it with `ERROR_STATUS[code]` as the HTTP status. */
export function errorBody(code: ErrorCode, message: string, flags?: readonly string[]): ApiError {
  return flags && flags.length > 0 ? { error: { code, message, flags: [...flags] } } : { error: { code, message } };
}

/** Browser side: read an error body if it is one, else null (never throws). */
export function readApiError(json: unknown): ApiError["error"] | null {
  const parsed = ApiError.safeParse(json);
  return parsed.success ? parsed.data.error : null;
}
