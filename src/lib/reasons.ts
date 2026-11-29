// Structured reasons derived only from the match data (D8.2). No weather (D6), no invented facts.
// The keys are the contract with docs/design/copy.md (`why.<key>`); the UI turns {key, params} into text.
import { analyze, hasScore, type DrinkRecord, type MatchOptions } from "./match";

export type ReasonKey = "allHave" | "missingOne" | "missingFew" | "substitution" | "iba" | "balance" | "classic" | "popular" | "pairing";
export type ReasonParams = Record<string, string | number>;
export interface Reason { key: ReasonKey; params: ReasonParams }
export interface ReasonOptions extends MatchOptions {
  /** Where the card came from: the daily classics list or TheCocktailDB's popular list. */
  source?: "classics" | "popular";
  /** Food flow only: a one-line pairing reason written by Lou's pairing rules. */
  pairing?: string;
}

export const MAX_REASONS = 3;
export const BALANCE_MIN_SCORE = 0.6;

/** Display names for the balance templates in match.ts. */
const TEMPLATE_NAME: Record<string, string> = {
  "sour 2:1:1": "sour",
  "dry sour ~3:1": "dry sour",
  "liqueur sour": "liqueur sour",
};

/**
 * Up to 3 reasons, in this order: allHave, missingOne, missingFew, substitution (one per substitute), iba, balance, classic, popular, pairing.
 * `a` in missingFew is the ingredients you have plus those you can substitute; `b` is the required count.
 */
export function reasons(drink: DrinkRecord, bar: readonly string[], opts: ReasonOptions = {}): Reason[] {
  const m = analyze(drink, bar, opts);
  const out: Reason[] = [];
  const n = m.required.length;
  // With an empty bar nothing is "had" or "missing": the coverage reasons would be misleading (AC-HOME-4).
  const scored = hasScore(bar);
  if (scored && n > 0 && m.missing.length === 0 && m.substitutions.length === 0) out.push({ key: "allHave", params: {} });
  if (scored && m.missing.length === 1) out.push({ key: "missingOne", params: { name: m.missing[0] ?? "" } });
  if (scored && m.missing.length > 1) out.push({ key: "missingFew", params: { a: m.have.length + m.substitutions.length, b: n } });
  for (const s of scored ? m.substitutions : []) out.push({ key: "substitution", params: { have: s.have, need: s.for } });
  if (m.iba && opts.source !== "classics") out.push({ key: "iba", params: {} });
  const template = TEMPLATE_NAME[m.balance.family];
  if (template !== undefined && m.balance.score >= BALANCE_MIN_SCORE) out.push({ key: "balance", params: { template } });
  if (opts.source === "classics") out.push({ key: "classic", params: {} });
  if (opts.source === "popular") out.push({ key: "popular", params: {} });
  if (opts.pairing) out.push({ key: "pairing", params: { reason: opts.pairing } });
  return out.slice(0, MAX_REASONS);
}
