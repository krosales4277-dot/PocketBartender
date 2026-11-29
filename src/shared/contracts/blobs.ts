// Netlify Blobs stores and key formats (ADR 0002 §5). Budget and proposal code imports names from here,
// never writes its own strings. No accounts, photos, tokens, emails or favourites in Blobs (D8 #3).
// Per-user keys use the Supabase `sub` (a UUID), validated here; never an email.
import { Day, SafeId } from "./common";

export const BLOB_STORES = {
  /** TheCocktailDB responses. Eventual consistency. Keys: lookup:<id>, filter:i:<name>, picks:<kind>:<day>. */
  cocktaildb: "cocktaildb",
  /** Proposals and their audit trail (who, when, commit SHA). Strong consistency. Key: <proposalId>. */
  proposals: "proposals",
  /** Daily counters: Claude tokens (all routes, vision share) and per-user call counts. Strong consistency. */
  budgets: "budgets",
} as const;

export type BlobStore = (typeof BLOB_STORES)[keyof typeof BLOB_STORES];

/** `/api/vision` may use at most this share of DAILY_TOKEN_BUDGET, so the console always has room (D8 follow-up). */
export const VISION_BUDGET_SHARE = 0.7;

/** Per-user console counters. */
export type ConsoleCounterKind = "messages" | "proposals";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function day(d: string): string {
  if (!Day.safeParse(d).success) throw new Error("blobKeys: invalid day");
  return d;
}
function sub(s: string): string {
  const v = s.toLowerCase();
  if (!UUID.test(v)) throw new Error("blobKeys: sub must be a UUID");
  return v;
}

export const blobKeys = {
  // cocktaildb
  lookup: (id: string) => `lookup:${id}`,
  filterByIngredient: (name: string) => `filter:i:${encodeURIComponent(name.trim().toLowerCase())}`,
  picks: (kind: "popular" | "classic", d: string) => `picks:${kind}:${day(d)}`,
  // proposals
  proposal: (id: string) => {
    if (!SafeId.safeParse(id).success) throw new Error("blobKeys: invalid proposal id");
    return id;
  },
  // budgets
  /** All Claude tokens for the day (vision + console), checked against DAILY_TOKEN_BUDGET. */
  claudeTokens: (d: string) => `claude-tokens:${day(d)}`,
  /** Vision's tokens for the day, checked against VISION_BUDGET_SHARE × DAILY_TOKEN_BUDGET. */
  visionTokens: (d: string) => `vision-tokens:${day(d)}`,
  /** One user's vision calls for the day. */
  visionCalls: (userSub: string, d: string) => `vision-calls:${sub(userSub)}:${day(d)}`,
  /** One user's console chat messages or proposals for the day. */
  consoleCount: (kind: ConsoleCounterKind, userSub: string, d: string) => `console:${kind}:${sub(userSub)}:${day(d)}`,
} as const;
