// Daily Claude token budget across all routes (skill rate-limits-and-cost-control).
// One counter per UTC day in the Blobs `ratelimit` store, read with strong consistency and updated
// with conditional writes (onlyIfNew for the first write of the day, onlyIfMatch(etag) afterwards),
// retrying on a lost race so concurrent functions don't overwrite each other's usage.
//
// Usage pattern in a function:
//   const gate = await checkBudget(store);           if (!gate.ok) return budgetExceededResponse(gate);
//   …call Claude…
//   await addUsage(store, tokensFromUsage(message.usage));
import { getStore } from "@netlify/blobs";
import { z } from "zod";

/** The subset of the Blobs Store API this module uses (so tests can pass an in-memory fake). */
export type BudgetStore = {
  getWithMetadata(key: string, opts: { type: "json"; consistency: "strong" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, data: unknown, opts: { onlyIfNew: true } | { onlyIfMatch: string }): Promise<{ modified: boolean; etag?: string }>;
};

export const BUDGET_STORE_NAME = "ratelimit";
/** Used only if DAILY_TOKEN_BUDGET is missing or invalid: small on purpose (fail cheap, not open). */
export const FALLBACK_DAILY_TOKEN_BUDGET = 200_000;
const MAX_WRITE_ATTEMPTS = 6;

const Counter = z.object({ used: z.number().int().nonnegative(), day: z.string() });

export function budgetStore(): BudgetStore {
  return getStore({ name: BUDGET_STORE_NAME, consistency: "strong" }) as unknown as BudgetStore;
}

/** Read DAILY_TOKEN_BUDGET (positive integer). Never logs the raw value. */
export function dailyTokenLimit(env: Record<string, string | undefined> = process.env): number {
  const raw = env.DAILY_TOKEN_BUDGET?.trim() ?? "";
  if (/^\d{1,12}$/.test(raw)) {
    const n = Number(raw);
    if (n > 0) return n;
  }
  return FALLBACK_DAILY_TOKEN_BUDGET;
}

export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function budgetKey(now: Date): string {
  return `claude-tokens:${utcDay(now)}`;
}

/** Seconds until the next UTC midnight (when the counter resets), at least 1. */
export function secondsUntilReset(now: Date): number {
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((next - now.getTime()) / 1000));
}

/**
 * Cost-weighted token count for one response. Cache writes cost more than plain input and cache reads
 * about a tenth (Claude pricing), so: input + cache_creation + output + ceil(cache_read / 10).
 */
export function tokensFromUsage(usage: {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}): number {
  const n =
    usage.input_tokens +
    usage.output_tokens +
    (usage.cache_creation_input_tokens ?? 0) +
    Math.ceil((usage.cache_read_input_tokens ?? 0) / 10);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
}

export type BudgetCheck =
  | { ok: true; used: number; limit: number; remaining: number }
  | { ok: false; used: number; limit: number; retryAfterSec: number };

async function readCounter(store: BudgetStore, key: string, day: string): Promise<{ used: number; etag: string | undefined; exists: boolean }> {
  const entry = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  if (!entry) return { used: 0, etag: undefined, exists: false };
  const parsed = Counter.safeParse(entry.data);
  // A corrupt counter is treated as fully used for today: fail closed on spend.
  const used = parsed.success && parsed.data.day === day ? parsed.data.used : Number.MAX_SAFE_INTEGER;
  return { used, etag: entry.etag, exists: true };
}

/** Call before any paid Claude request. */
export async function checkBudget(store: BudgetStore, opts: { now?: Date; limit?: number } = {}): Promise<BudgetCheck> {
  const now = opts.now ?? new Date();
  const limit = opts.limit ?? dailyTokenLimit();
  const { used } = await readCounter(store, budgetKey(now), utcDay(now));
  if (used >= limit) return { ok: false, used, limit, retryAfterSec: secondsUntilReset(now) };
  return { ok: true, used, limit, remaining: limit - used };
}

/**
 * Add tokens to today's counter with optimistic concurrency. Returns the new total, or
 * `recorded: false` if every attempt lost a race (logged by the caller; the next call still counts).
 */
export async function addUsage(
  store: BudgetStore,
  tokens: number,
  opts: { now?: Date; sleep?: (ms: number) => Promise<void> } = {},
): Promise<{ recorded: boolean; used: number }> {
  const now = opts.now ?? new Date();
  const key = budgetKey(now);
  const day = utcDay(now);
  const add = Math.max(0, Math.ceil(tokens));
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let used = 0;
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const cur = await readCounter(store, key, day);
    const base = cur.used === Number.MAX_SAFE_INTEGER ? 0 : cur.used; // repair a corrupt counter by rewriting it
    used = base + add;
    const value = { used, day };
    const res =
      cur.exists && cur.etag
        ? await store.setJSON(key, value, { onlyIfMatch: cur.etag })
        : await store.setJSON(key, value, { onlyIfNew: true });
    if (res.modified) return { recorded: true, used };
    await sleep(10 + Math.floor(Math.random() * 40 * (attempt + 1)));
  }
  return { recorded: false, used };
}

/** 429 for an exhausted daily budget, with Retry-After and the headers every function sets itself. */
export function budgetExceededResponse(check: { retryAfterSec: number }): Response {
  return new Response(
    JSON.stringify({
      error: { code: "budget_exhausted", message: "Today's AI budget is used up. Please try again tomorrow." },
    }),
    {
      status: 429,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
        "retry-after": String(check.retryAfterSec),
      },
    },
  );
}
