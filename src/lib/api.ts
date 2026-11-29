// The only network layer the screens use: our own /api/* with the shared contracts (never TheCocktailDB from the browser).
// Public drinks routes need no token; /api/vision and /api/console/* go through apiFetch (lib/supabase.ts) with the session token.
import { z } from "zod";
import { CandidatesResponse, LookupResponse, PicksResponse, candidatesSearch, type Recipe } from "../shared/contracts/drinks";
import { VisionResponse, type VisionRequest } from "../shared/contracts/vision";
import { readApiError } from "../shared/contracts/errors";

export type FailureKind = "offline" | "rate_limited" | "budget" | "unauthorized" | "forbidden" | "not_found" | "bad_photo" | "unavailable" | "server";

export class ApiFailure extends Error {
  constructor(readonly kind: FailureKind, readonly status = 0, readonly retryAfter: number | null = null) {
    super(kind);
    this.name = "ApiFailure";
  }
}

function retryAfterOf(res: Response): number | null {
  const n = Number(res.headers.get("retry-after"));
  return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 3600) : null;
}

async function failureFrom(res: Response): Promise<ApiFailure> {
  const body = await res.json().catch(() => null) as unknown;
  const code = readApiError(body)?.code ?? "";
  const s = res.status;
  if (s === 401) return new ApiFailure("unauthorized", s);
  if (s === 403) return new ApiFailure("forbidden", s);
  if (s === 404) return new ApiFailure("not_found", s);
  if (s === 429) return new ApiFailure(code === "budget_exceeded" ? "budget" : "rate_limited", s, retryAfterOf(res));
  if (s === 400 || s === 413 || s === 415 || s === 422) return new ApiFailure("bad_photo", s);
  if (s === 503 || s === 502 || s === 504) return new ApiFailure("unavailable", s, retryAfterOf(res));
  return new ApiFailure("server", s);
}

async function send(doFetch: () => Promise<Response>): Promise<Response> {
  let res: Response;
  try { res = await doFetch(); } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw e;
    throw new ApiFailure(typeof navigator !== "undefined" && navigator.onLine === false ? "offline" : "unavailable");
  }
  if (!res.ok) throw await failureFrom(res);
  return res;
}

async function parse<S extends z.ZodType>(res: Response, schema: S): Promise<z.infer<S>> {
  const json = await res.json().catch(() => null) as unknown;
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new ApiFailure("server", res.status);
  return parsed.data;
}

/** Every recipe the screens have seen, so a card can open its detail page without another call. */
const known = new Map<string, Recipe>();
export const rememberRecipes = (list: readonly Recipe[]): void => { for (const r of list) known.set(r.id, r); };
export const knownRecipe = (id: string): Recipe | undefined => known.get(id);
export const knownRecipes = (): Recipe[] => [...known.values()];

export async function getPicks(): Promise<PicksResponse> {
  const out = await parse(await send(() => fetch("/api/drinks/picks", { credentials: "same-origin" })), PicksResponse);
  rememberRecipes(out.drinks);
  return out;
}

export async function lookupDrink(id: string): Promise<Recipe> {
  const out = await parse(await send(() => fetch(`/api/drinks/lookup?id=${encodeURIComponent(id)}`, { credentials: "same-origin" })), LookupResponse);
  rememberRecipes([out.drink]);
  return out.drink;
}

export async function getCandidates(names: readonly string[]): Promise<Recipe[]> {
  const out = await parse(await send(() => fetch(`/api/drinks/candidates?${candidatesSearch(names)}`, { credentials: "same-origin" })), CandidatesResponse);
  rememberRecipes(out.drinks);
  return out.drinks;
}

/** Photo to ingredients. Signed-in only: a 401 is reported as "unauthorized" so the caller can open the sheet and retry once. */
export async function postVision(body: VisionRequest, signal?: AbortSignal): Promise<VisionResponse> {
  const { apiFetch } = await import("./supabase");
  const init: RequestInit = { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
  if (signal) init.signal = signal;
  return parse(await send(() => apiFetch("/api/vision", init)), VisionResponse);
}

/** Settings "Agents" row: shown only when the server says this person may use the console (200). 401/403/503 hide it. */
export async function canUseAgents(): Promise<boolean> {
  try {
    const { apiFetch } = await import("./supabase");
    const res = await apiFetch("/api/console/agents", { method: "GET" });
    return res.status === 200;
  } catch { return false; }
}
