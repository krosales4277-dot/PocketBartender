// Cost guard for /api/vision: the daily total, vision's 70 % share and a per-user daily call cap (ADR 0002 §5).
// Counters live in the `budgets` store with strong consistency under the keys in blobKeys, as { used, day }
// (the same shape _shared/budget.ts uses for the total), written with conditional writes so concurrent
// calls don't overwrite each other. Fails closed: a store error or a missing DAILY_TOKEN_BUDGET is a 503.
import { getStore } from "@netlify/blobs";
import { z } from "zod";
import { BLOB_STORES, VISION_BUDGET_SHARE, blobKeys } from "../../../src/shared/contracts/blobs";
import { dayOf } from "../../../src/shared/contracts/common";

/** One account's vision calls per UTC day. A starting value: Vera and Juno own the final number. */
export const VISION_CALLS_PER_USER_PER_DAY = 40;
const MAX_WRITE_ATTEMPTS = 6;

export type CounterStore = {
  getWithMetadata(key: string, opts: { type: "json"; consistency: "strong" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, data: unknown, opts: { onlyIfNew: true } | { onlyIfMatch: string }): Promise<{ modified: boolean; etag?: string }>;
};
export const visionBudgetStore = (): CounterStore => getStore({ name: BLOB_STORES.budgets, consistency: "strong" }) as unknown as CounterStore;

export class BudgetConfigError extends Error {}

/** DAILY_TOKEN_BUDGET as a positive integer, else BudgetConfigError (no fallback: fail closed). */
export function readDailyBudget(env: Record<string, string | undefined> = process.env): number {
  const raw = env["DAILY_TOKEN_BUDGET"]?.trim() ?? "";
  if (!/^\d{1,12}$/.test(raw) || Number(raw) <= 0) throw new BudgetConfigError("DAILY_TOKEN_BUDGET missing or invalid");
  return Number(raw);
}

export const secondsToUtcMidnight = (now: Date): number =>
  Math.max(1, Math.ceil((Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime()) / 1000));

const Counter = z.object({ used: z.number().int().nonnegative(), day: z.string() });

async function read(store: CounterStore, key: string, day: string) {
  const e = await store.getWithMetadata(key, { type: "json", consistency: "strong" });
  if (!e) return { used: 0, etag: undefined as string | undefined, exists: false };
  const p = Counter.safeParse(e.data);
  return { used: p.success && p.data.day === day ? p.data.used : Number.MAX_SAFE_INTEGER, etag: e.etag, exists: true }; // corrupt = full (fail closed)
}

export async function readUsed(store: CounterStore, key: string, day: string): Promise<number> {
  return (await read(store, key, day)).used;
}

/** Add to a counter; with `cap`, refuse (without writing) when the counter is already at the cap. */
export async function bump(store: CounterStore, key: string, day: string, add: number, cap?: number): Promise<{ ok: boolean; used: number }> {
  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt++) {
    const cur = await read(store, key, day);
    if (cap !== undefined && cur.used >= cap) return { ok: false, used: cur.used };
    const base = cur.used === Number.MAX_SAFE_INTEGER ? 0 : cur.used;
    const used = base + Math.max(0, Math.ceil(add));
    const res = cur.exists && cur.etag
      ? await store.setJSON(key, { used, day }, { onlyIfMatch: cur.etag })
      : await store.setJSON(key, { used, day }, { onlyIfNew: true });
    if (res.modified) return { ok: true, used };
    await new Promise<void>((r) => setTimeout(r, 10 + Math.floor(Math.random() * 40 * (attempt + 1))));
  }
  throw new Error("budget counter busy");
}

export type Reservation = { ok: true } | { ok: false; reason: "total" | "vision_share" | "user_calls"; retryAfterSec: number };

/** Before the Claude call: total and vision-share checks, then take one of this user's daily calls. */
export async function reserveVisionCall(store: CounterStore, userSub: string, now: Date, limit: number): Promise<Reservation> {
  const day = dayOf(now);
  const retryAfterSec = secondsToUtcMidnight(now);
  if ((await readUsed(store, blobKeys.claudeTokens(day), day)) >= limit) return { ok: false, reason: "total", retryAfterSec };
  if ((await readUsed(store, blobKeys.visionTokens(day), day)) >= Math.floor(limit * VISION_BUDGET_SHARE)) return { ok: false, reason: "vision_share", retryAfterSec };
  const call = await bump(store, blobKeys.visionCalls(userSub, day), day, 1, VISION_CALLS_PER_USER_PER_DAY);
  return call.ok ? { ok: true } : { ok: false, reason: "user_calls", retryAfterSec };
}

/** After the Claude call: add the tokens to the total and to vision's share. */
export async function recordVisionTokens(store: CounterStore, now: Date, tokens: number): Promise<void> {
  const day = dayOf(now);
  await bump(store, blobKeys.claudeTokens(day), day, tokens);
  await bump(store, blobKeys.visionTokens(day), day, tokens);
}
