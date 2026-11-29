// Daily Claude token budget and per-user daily counters (threat model §8, ADR 0002 §5, D8 follow-ups).
//
// Store: Blobs `budgets` (strong consistency), keys only from `blobKeys` in src/shared/contracts/blobs.ts.
// Rules:
//   * DAILY_TOKEN_BUDGET is required. Missing, non-numeric or ≤ 0 → 503 budget_not_configured (fail closed).
//     A Blobs read or write error → fail closed too.
//   * RESERVE BEFORE EVERY PAID CALL: `used + reserve > budget` → 429 budget_exceeded (Retry-After = seconds
//     to 00:00 UTC). Otherwise write `used + reserve` (onlyIfNew / onlyIfMatch, retried on a lost race)
//     BEFORE calling Claude. Settle with the real usage afterwards; if the call fails, keep the reserve.
//   * Vision may use at most VISION_BUDGET_SHARE (70 %) of the daily budget, so the console keeps 30 %.
//   * Per-user daily counters cap one account: vision calls, console messages, console proposals.
//
// Usage (console chat; vision is the same with route "vision"):
//   const r = await reserveTokens(store, { route: "console", tokens: estimate });   // throws BudgetError
//   …call Claude…
//   await settleTokens(store, r, tokensFromUsage(message.usage));
// Per-user counter:  await countUserCall(store, { kind: "messages", sub });          // throws BudgetError
import { getStore } from "@netlify/blobs";
import { BLOB_STORES, VISION_BUDGET_SHARE, blobKeys } from "../../../src/shared/contracts/blobs";
import { dayOf } from "../../../src/shared/contracts/common";
import { ERROR_STATUS, errorBody } from "../../../src/shared/contracts/errors";

/** The subset of the Blobs Store API this module uses (tests pass an in-memory fake). */
export type BudgetStore = {
  getWithMetadata(key: string, opts: { type: "json"; consistency: "strong" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, data: unknown, opts: { onlyIfNew: true } | { onlyIfMatch: string }): Promise<{ modified: boolean; etag?: string }>;
};

export function budgetsStore(): BudgetStore {
  return getStore({ name: BLOB_STORES.budgets, consistency: "strong" }) as unknown as BudgetStore;
}

/** Per-user daily limits (defaults agreed for v1; Vera and Juno may tune them). */
export const USER_DAILY_LIMITS = Object.freeze({ vision: 30, messages: 200, proposals: 20 });
export type UserCounterKind = keyof typeof USER_DAILY_LIMITS;

const MAX_WRITE_ATTEMPTS = 5;

export type BudgetErrorCode = "budget_not_configured" | "budget_exceeded";

export class BudgetError extends Error {
  constructor(
    readonly code: BudgetErrorCode,
    /** Seconds until 00:00 UTC; set for budget_exceeded. */
    readonly retryAfterSec?: number,
    /** Which limit: "daily" tokens, the "vision" share, or a per-user counter. For logs and UI copy only. */
    readonly scope: "config" | "daily" | "vision" | UserCounterKind = "config",
  ) {
    super(code);
    this.name = "BudgetError";
  }
}

/** Read DAILY_TOKEN_BUDGET (positive integer). Throws budget_not_configured. Never logs the value. */
export function readDailyBudget(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DAILY_TOKEN_BUDGET?.trim() ?? "";
  if (/^\d{1,12}$/.test(raw)) {
    const n = Number(raw);
    if (Number.isSafeInteger(n) && n > 0) return n;
  }
  throw new BudgetError("budget_not_configured");
}

/** Seconds until the next UTC midnight (when every counter resets), at least 1. */
export function secondsUntilReset(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/**
 * Cost-weighted tokens for one response: input + output + 1.25 × cache writes + 0.1 × cache reads
 * (Claude pricing ratios), rounded up.
 */
export function tokensFromUsage(usage: {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
} | null | undefined): number {
  if (!usage) return 0;
  const n =
    (usage.input_tokens ?? 0) +
    (usage.output_tokens ?? 0) +
    1.25 * (usage.cache_creation_input_tokens ?? 0) +
    0.1 * (usage.cache_read_input_tokens ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
}

// ---------- counters ----------
type Counter = { used: number; etag: string | undefined; exists: boolean };

/** Counters are `{ used, day }`, the same shape _shared/vision-budget.ts reads and writes on the shared keys. */
function dayFromKey(key: string): string {
  return /(\d{4}-\d{2}-\d{2})$/.exec(key)?.[1] ?? "";
}

async function readCounter(store: BudgetStore, key: string): Promise<Counter> {
  let entry: { data: unknown; etag?: string } | null;
  try {
    entry = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  } catch {
    throw new BudgetError("budget_not_configured"); // can't read → fail closed
  }
  if (!entry) return { used: 0, etag: undefined, exists: false };
  const data = entry.data as { used?: unknown; day?: unknown } | null;
  const used = data?.used;
  // A corrupt counter counts as fully used: fail closed on spend until the day rolls over.
  const ok = typeof used === "number" && Number.isSafeInteger(used) && used >= 0 && data?.day === dayFromKey(key);
  return { used: ok ? used : Number.MAX_SAFE_INTEGER, etag: entry.etag, exists: true };
}

/**
 * Add `delta` (may be negative) to a counter with optimistic concurrency, after `guard(current)` approves.
 * guard returns a BudgetError to refuse. Returns the new value.
 */
async function bump(store: BudgetStore, key: string, delta: number, guard?: (used: number) => BudgetError | null): Promise<number> {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const cur = await readCounter(store, key);
    const refused = guard?.(cur.used);
    if (refused) throw refused;
    const base = cur.used === Number.MAX_SAFE_INTEGER ? 0 : cur.used;
    const used = Math.max(0, base + delta);
    const value = { used, day: dayFromKey(key) };
    let res: { modified: boolean };
    try {
      res = cur.exists && cur.etag
        ? await store.setJSON(key, value, { onlyIfMatch: cur.etag })
        : await store.setJSON(key, value, { onlyIfNew: true });
    } catch {
      throw new BudgetError("budget_not_configured");
    }
    if (res.modified) return used;
    await new Promise<void>((r) => setTimeout(r, 5 + Math.floor(Math.random() * 20 * (attempt + 1))));
  }
  throw new BudgetError("budget_not_configured"); // persistent contention: fail closed
}

export type Route = "console" | "vision";
export type Reservation = { route: Route; day: string; tokens: number };

/**
 * Reserve `tokens` for one Claude call BEFORE making it. Throws BudgetError (budget_not_configured or
 * budget_exceeded with retryAfterSec). For vision, also reserves against the 70 % vision share.
 */
export async function reserveTokens(
  store: BudgetStore,
  opts: { route: Route; tokens: number; now?: Date; env?: Record<string, string | undefined> },
): Promise<Reservation> {
  const now = opts.now ?? new Date();
  const budget = readDailyBudget(opts.env);
  const day = dayOf(now);
  const tokens = Math.max(1, Math.ceil(opts.tokens));
  const exceeded = (scope: "daily" | "vision") => new BudgetError("budget_exceeded", secondsUntilReset(now), scope);

  if (opts.route === "vision") {
    const cap = Math.floor(budget * VISION_BUDGET_SHARE);
    await bump(store, blobKeys.visionTokens(day), tokens, (used) => (used + tokens > cap ? exceeded("vision") : null));
  }
  try {
    await bump(store, blobKeys.claudeTokens(day), tokens, (used) => (used + tokens > budget ? exceeded("daily") : null));
  } catch (err) {
    // Give the vision share back so a refused call doesn't eat it.
    if (opts.route === "vision") await bump(store, blobKeys.visionTokens(day), -tokens).catch(() => undefined);
    throw err;
  }
  return { route: opts.route, day, tokens };
}

/**
 * Replace a reservation with what the call really cost. Pass `undefined` when the call failed without usage:
 * the reserve is then kept (stricter). Never throws; returns false if the write failed (log the code only).
 */
export async function settleTokens(store: BudgetStore, r: Reservation, actualTokens: number | undefined): Promise<boolean> {
  if (actualTokens === undefined) return true;
  const delta = Math.ceil(actualTokens) - r.tokens;
  if (delta === 0) return true;
  try {
    await bump(store, blobKeys.claudeTokens(r.day), delta);
    if (r.route === "vision") await bump(store, blobKeys.visionTokens(r.day), delta);
    return true;
  } catch {
    return false;
  }
}

/**
 * Count one call against a per-user daily limit (`sub` from a verified token, never client text).
 * Throws budget_exceeded when the limit is reached, budget_not_configured on store errors.
 */
export async function countUserCall(
  store: BudgetStore,
  opts: { kind: UserCounterKind; sub: string; now?: Date; limits?: Partial<Record<UserCounterKind, number>> },
): Promise<number> {
  const now = opts.now ?? new Date();
  const day = dayOf(now);
  const limit = opts.limits?.[opts.kind] ?? USER_DAILY_LIMITS[opts.kind];
  let key: string;
  try {
    key = opts.kind === "vision" ? blobKeys.visionCalls(opts.sub, day) : blobKeys.consoleCount(opts.kind, opts.sub, day);
  } catch {
    throw new BudgetError("budget_not_configured");
  }
  return bump(store, key, 1, (used) => (used + 1 > limit ? new BudgetError("budget_exceeded", secondsUntilReset(now), opts.kind) : null));
}

const MESSAGES: Record<BudgetErrorCode, string> = {
  budget_not_configured: "The usage budget isn't set up or can't be checked right now, so AI features are paused.",
  budget_exceeded: "Today's AI budget is used up. It resets at midnight UTC.",
};

/** Browser-safe message for a BudgetError (per-user limits get their own wording). */
export function budgetErrorMessage(err: BudgetError): string {
  if (err.code === "budget_exceeded" && (err.scope === "messages" || err.scope === "proposals" || err.scope === "vision")) {
    return "You've reached today's limit for this. It resets at midnight UTC.";
  }
  return MESSAGES[err.code];
}

/** `{ error }` response for a BudgetError: 503 budget_not_configured, or 429 budget_exceeded with Retry-After. */
export function budgetErrorResponse(err: BudgetError): Response {
  const headers: Record<string, string> = {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  };
  if (err.code === "budget_exceeded") headers["retry-after"] = String(err.retryAfterSec ?? 3600);
  return new Response(JSON.stringify(errorBody(err.code, budgetErrorMessage(err))), { status: ERROR_STATUS[err.code], headers });
}
