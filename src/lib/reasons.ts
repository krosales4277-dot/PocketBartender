// Plain statements derived only from the match data (D8.2). No weather (D6), no invented facts.
import { analyze, type DrinkRecord, type MatchOptions } from "./match";

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const list = (xs: readonly string[]) => xs.join(", ");

export function reasons(drink: DrinkRecord, bar: readonly string[], opts?: MatchOptions): string[] {
  const m = analyze(drink, bar, opts);
  const out: string[] = [];
  const n = m.required.length;
  if (n > 0) {
    if (m.missing.length === 0 && m.substitutions.length === 0) out.push(`You have all ${plural(n, "required ingredient")}`);
    else out.push(`You have ${m.have.length} of ${plural(n, "required ingredient")}`);
  }
  for (const s of m.substitutions) out.push(`Substitution: ${s.have} for ${s.for}`);
  if (m.missing.length) out.push(`Missing: ${list(m.missing)}`);
  if (m.iba) out.push("IBA official cocktail");
  if (m.balance.family !== "unknown" && m.balance.score >= 0.6) out.push(`Proportions are close to the classic ${m.balance.family} template`);
  if (m.optional.length) out.push(`Nice to have: ${list(m.optional)}`);
  return out;
}
