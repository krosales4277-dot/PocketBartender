// Console API calls from the browser. Same-origin /api/console/* only, via apiFetch (adds the Bearer token).
// State-changing calls add the x-pb-console header (the server also checks Origin and Sec-Fetch-Site).
// Every response is validated with the shared contracts; anything unexpected becomes a generic failure.
import { CONSOLE_HEADER } from "../../shared/contracts/console";
import { readApiError } from "../../shared/contracts/errors";
import { apiFetch } from "../../lib/supabase";
import type { z } from "zod";

/**
 * Header the server sets on the "switched off" response: "disabled" when CONSOLE_ENABLED isn't "true", and
 * "approve-disabled" when only CONSOLE_APPROVE_ENABLED is off (Approve route; review and Reject still work).
 */
export const CONSOLE_STATE_HEADER = "x-pb-console-state";

export type Failure =
  | { kind: "disabled" }
  | { kind: "approve_disabled" }
  | { kind: "offline" }
  | { kind: "signed_out" }
  | { kind: "reauth" }
  | { kind: "forbidden" }
  | { kind: "not_configured" }
  | { kind: "rate_limited"; retryAfterSec: number | null }
  | { kind: "budget"; code: "budget_exceeded" | "budget_not_configured"; message: string }
  | { kind: "api"; status: number; code: string; message: string; flags: string[] }
  | { kind: "network" }
  | { kind: "aborted" };

export type Result<T> = { ok: true; data: T } | { ok: false; failure: Failure };

/** Classify a non-2xx response (body not yet read). */
export async function failureOf(res: Response): Promise<Failure> {
  const state = res.headers.get(CONSOLE_STATE_HEADER);
  if (state === "disabled") return { kind: "disabled" };
  if (state === "approve-disabled") return { kind: "approve_disabled" };
  const err = readApiError(await res.json().catch(() => null));
  const code = err?.code ?? "";
  const retry = Number(res.headers.get("retry-after"));
  if (code === "reauth_required") return { kind: "reauth" };
  if (res.status === 401) return { kind: "signed_out" };
  if (code === "auth_not_configured") return { kind: "not_configured" };
  if (res.status === 403 && code !== "csrf_failed") return { kind: "forbidden" };
  if (code === "budget_exceeded" || code === "budget_not_configured") {
    return { kind: "budget", code, message: err?.message ?? "" };
  }
  if (res.status === 429) return { kind: "rate_limited", retryAfterSec: Number.isFinite(retry) && retry > 0 ? retry : null };
  return { kind: "api", status: res.status, code, message: err?.message ?? "", flags: err?.flags ?? [] };
}

function thrown(e: unknown): Failure {
  if (e instanceof DOMException && e.name === "AbortError") return { kind: "aborted" };
  return typeof navigator !== "undefined" && navigator.onLine === false ? { kind: "offline" } : { kind: "network" };
}

/** GET + validate. */
export async function getJson<S extends z.ZodType>(path: string, schema: S, signal?: AbortSignal): Promise<Result<z.infer<S>>> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, failure: { kind: "offline" } };
  try {
    const res = await apiFetch(path, { method: "GET", headers: { accept: "application/json" }, ...(signal ? { signal } : {}) });
    if (!res.ok) return { ok: false, failure: await failureOf(res) };
    const parsed = schema.safeParse(await res.json().catch(() => null));
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, failure: { kind: "api", status: 502, code: "bad_response", message: "", flags: [] } };
  } catch (e) {
    return { ok: false, failure: thrown(e) };
  }
}

/** POST a JSON body to a console write route (adds x-pb-console). Returns the raw Response for streaming callers. */
export async function postConsole(path: string, body: unknown, signal?: AbortSignal): Promise<Response> {
  return apiFetch(path, {
    method: "POST",
    headers: { "content-type": "application/json", [CONSOLE_HEADER.name]: CONSOLE_HEADER.value },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });
}

/** POST + validate a JSON answer. */
export async function postJson<S extends z.ZodType>(path: string, body: unknown, schema: S): Promise<Result<z.infer<S>>> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return { ok: false, failure: { kind: "offline" } };
  try {
    const res = await postConsole(path, body);
    if (!res.ok) return { ok: false, failure: await failureOf(res) };
    const parsed = schema.safeParse(await res.json().catch(() => null));
    return parsed.success ? { ok: true, data: parsed.data } : { ok: false, failure: { kind: "api", status: 502, code: "bad_response", message: "", flags: [] } };
  } catch (e) {
    return { ok: false, failure: thrown(e) };
  }
}

export { thrown as failureFromThrow };
