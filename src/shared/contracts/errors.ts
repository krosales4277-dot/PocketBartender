// The one error shape for every /api/* response: { error: { code, message } } with the right HTTP status.
// `message` is short, human and generic; never upstream details, tokens, env values or stack traces.
import { z } from "zod";

/** Known codes and their HTTP status. Functions use these; clients branch on `code`, not on `message`. */
export const ERROR_STATUS = {
  bad_request: 400,
  missing_token: 401,
  invalid_token: 401,
  token_expired: 401,
  reauth_required: 401,
  forbidden: 403,
  no_profile: 403,
  mfa_required: 403,
  csrf_failed: 403,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  already_decided: 409,
  payload_too_large: 413,
  unsupported_media_type: 415,
  photo_unreadable: 422,
  path_denied: 422,
  content_flagged: 422,
  rate_limited: 429,
  internal: 500,
  upstream_unavailable: 502,
  auth_unavailable: 503,
  budget_exceeded: 503,
  upstream_timeout: 504,
} as const satisfies Record<string, number>;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as ErrorCode[];

/**
 * Parsing schema. `code` is any snake_case string (not an enum) so an old installed client still
 * parses a code added later; it then falls back to its generic error state.
 */
export const ApiError = z.object({
  error: z.object({
    code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
    message: z.string().min(1).max(300),
  }),
});
export type ApiError = z.infer<typeof ApiError>;

/** Build the body for a known code. Pair it with `ERROR_STATUS[code]` as the HTTP status. */
export function errorBody(code: ErrorCode, message: string): ApiError {
  return { error: { code, message } };
}

/** Browser side: read an error body if it is one, else null (never throws). */
export function readApiError(json: unknown): ApiError["error"] | null {
  const parsed = ApiError.safeParse(json);
  return parsed.success ? parsed.data.error : null;
}
