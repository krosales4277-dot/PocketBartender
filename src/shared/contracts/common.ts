// Shared building blocks for every contract. ADR: docs/adr/0002-full-app.md.
// Rule: every JSON response body carries `version: 1`. A breaking change gets a new path (/api/v2/...)
// and a new schema, because an installed PWA may run old code for days.
import { z } from "zod";

export const CONTRACT_VERSION = 1 as const;
export const Version = z.literal(CONTRACT_VERSION);

/** Ids we put in URLs and Blobs keys (proposal ids): short, URL-safe; letters, digits, `_` and `-` only (no `:`, dots or slashes). */
export const SafeId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid id.");
/** TheCocktailDB drink id: digits only. */
export const DrinkId = z.string().regex(/^\d{1,10}$/, "Invalid drink id.");
/** Calendar day in UTC, used for daily picks and daily budgets. */
export const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Invalid day.");
/** ISO 8601 timestamp produced by `new Date().toISOString()`. */
export const Timestamp = z.iso.datetime();

/** UTC day string for a date: the same function on both sides keeps daily rotation deterministic. */
export function dayOf(date: Date): string {
  return date.toISOString().slice(0, 10);
}
