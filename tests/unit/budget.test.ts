// Daily Claude budget and per-user counters (netlify/functions/_shared/budget.ts), threat model §8.
import { describe, expect, it } from "vitest";
import {
  BudgetError, USER_DAILY_LIMITS, budgetErrorResponse, countUserCall, readDailyBudget, reserveTokens, secondsUntilReset, settleTokens, tokensFromUsage,
} from "../../netlify/functions/_shared/budget";
import { blobKeys } from "../../src/shared/contracts/blobs";
import { FakeBlobStore } from "../helpers/fake-blobs";

const NOW = new Date("2026-11-29T22:00:00Z");
const DAY = "2026-11-29";
const SUB = "11111111-2222-4333-8444-555555555555";
const env = (v: string | undefined) => ({ DAILY_TOKEN_BUDGET: v });

describe("DAILY_TOKEN_BUDGET", () => {
  it("is required: missing, empty, zero, negative or non-numeric fail closed", () => {
    for (const v of [undefined, "", "0", "-5", "1e6", "abc", "10.5"]) {
      expect(() => readDailyBudget(env(v)), String(v)).toThrow(BudgetError);
    }
    expect(readDailyBudget(env(" 500000 "))).toBe(500_000);
  });

  it("refuses before any write when it is missing", async () => {
    const store = new FakeBlobStore();
    await expect(reserveTokens(store, { route: "console", tokens: 10, now: NOW, env: {} })).rejects.toMatchObject({ code: "budget_not_configured" });
    expect(store.writes).toEqual([]);
  });
});

describe("reserve before the call, settle after", () => {
  it("reserves into the shared claude-tokens counter as { used, day } and settles to the real usage", async () => {
    const store = new FakeBlobStore();
    const r = await reserveTokens(store, { route: "console", tokens: 9_000, now: NOW, env: env("100000") });
    expect(store.peek(blobKeys.claudeTokens(DAY))).toEqual({ used: 9_000, day: DAY });
    expect(await settleTokens(store, r, 1_200)).toBe(true);
    expect(store.peek(blobKeys.claudeTokens(DAY))).toEqual({ used: 1_200, day: DAY });
  });

  it("keeps the reserve when the call failed without usage", async () => {
    const store = new FakeBlobStore();
    const r = await reserveTokens(store, { route: "console", tokens: 500, now: NOW, env: env("1000") });
    await settleTokens(store, r, undefined);
    expect(store.peek(blobKeys.claudeTokens(DAY))).toEqual({ used: 500, day: DAY });
  });

  it("answers 429 budget_exceeded with Retry-After to UTC midnight when the reserve would go over", async () => {
    const store = new FakeBlobStore();
    store.put(blobKeys.claudeTokens(DAY), { used: 900, day: DAY });
    const err = await reserveTokens(store, { route: "console", tokens: 200, now: NOW, env: env("1000") }).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "budget_exceeded", retryAfterSec: 7200 });
    const res = budgetErrorResponse(err as BudgetError);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("7200");
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("budget_exceeded");
    expect(store.peek(blobKeys.claudeTokens(DAY))).toEqual({ used: 900, day: DAY });
  });

  it("caps vision at 70 % of the budget so the console keeps 30 %", async () => {
    const store = new FakeBlobStore();
    await reserveTokens(store, { route: "vision", tokens: 700, now: NOW, env: env("1000") });
    await expect(reserveTokens(store, { route: "vision", tokens: 1, now: NOW, env: env("1000") })).rejects.toMatchObject({ code: "budget_exceeded", scope: "vision" });
    await expect(reserveTokens(store, { route: "console", tokens: 300, now: NOW, env: env("1000") })).resolves.toMatchObject({ tokens: 300 });
    expect(store.peek(blobKeys.visionTokens(DAY))).toEqual({ used: 700, day: DAY });
  });

  it("fails closed when Blobs can't be read or written, and treats a corrupt counter as used up", async () => {
    const store = new FakeBlobStore();
    store.failReads = true;
    await expect(reserveTokens(store, { route: "console", tokens: 1, now: NOW, env: env("1000") })).rejects.toMatchObject({ code: "budget_not_configured" });
    store.failReads = false;
    store.failWrites = true;
    await expect(reserveTokens(store, { route: "console", tokens: 1, now: NOW, env: env("1000") })).rejects.toMatchObject({ code: "budget_not_configured" });
    store.failWrites = false;
    store.put(blobKeys.claudeTokens(DAY), { used: "lots" });
    await expect(reserveTokens(store, { route: "console", tokens: 1, now: NOW, env: env("1000") })).rejects.toMatchObject({ code: "budget_exceeded" });
    expect(budgetErrorResponse(new BudgetError("budget_not_configured")).status).toBe(503);
  });

  it("survives a racing writer without losing either reservation", async () => {
    const store = new FakeBlobStore();
    let raced = false;
    store.beforeWrite = async () => {
      if (raced) return;
      raced = true;
      store.put(blobKeys.claudeTokens(DAY), { used: 100, day: DAY });
    };
    await reserveTokens(store, { route: "console", tokens: 50, now: NOW, env: env("1000") });
    expect(store.peek(blobKeys.claudeTokens(DAY))).toEqual({ used: 150, day: DAY });
  });
});

describe("per-user daily counters", () => {
  it("counts console messages per user and refuses past the limit", async () => {
    const store = new FakeBlobStore();
    for (let i = 0; i < 3; i++) await countUserCall(store, { kind: "messages", sub: SUB, now: NOW, limits: { messages: 3 } });
    await expect(countUserCall(store, { kind: "messages", sub: SUB, now: NOW, limits: { messages: 3 } })).rejects.toMatchObject({ code: "budget_exceeded", scope: "messages" });
    expect(store.peek(blobKeys.consoleCount("messages", SUB, DAY))).toEqual({ used: 3, day: DAY });
    expect(USER_DAILY_LIMITS).toEqual({ vision: 30, messages: 200, proposals: 20 });
  });

  it("refuses a sub that isn't a UUID instead of building a key from it", async () => {
    await expect(countUserCall(new FakeBlobStore(), { kind: "proposals", sub: "someone@example.com", now: NOW })).rejects.toMatchObject({ code: "budget_not_configured" });
  });
});

describe("helpers", () => {
  it("weights cache writes 1.25 and cache reads 0.1", () => {
    expect(tokensFromUsage({ input_tokens: 100, output_tokens: 50, cache_creation_input_tokens: 1000, cache_read_input_tokens: 1000 })).toBe(100 + 50 + 1250 + 100);
    expect(tokensFromUsage(undefined)).toBe(0);
  });

  it("counts seconds to the next UTC midnight", () => {
    expect(secondsUntilReset(NOW)).toBe(7200);
    expect(secondsUntilReset(new Date("2026-11-29T23:59:59.900Z"))).toBe(1);
  });
});
