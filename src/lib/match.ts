// Pure scoring for Pocket Bartender (mixology-and-pairing skill; docs/notes/scoring.md). No dependencies, no weather (D6).
// raw = 100*coverage - 25*missing - 8*substitutions + 10*exact + 6*IBA + 5*balance
// Display 0-100 = raw / MAX_RAW * 100 on a fixed scale (D8 follow-up), so a drink's score never changes with the list; sort by raw, then name.

export type DrinkRecord = Record<string, string | null | undefined>;
export type Role = "spirit" | "liqueur" | "citrus" | "sweet" | "mixer" | "garnish" | "rim" | "other";
export interface Line { name: string; measure: string | null; ml: number | null; role: Role; required: boolean }
export interface Substitution { have: string; for: string }
export interface Balance { family: string; ratio: string; score: number }
export interface MatchOptions { staples?: readonly string[] }
export interface Match {
  id: string; name: string;
  required: string[]; optional: string[];
  have: string[]; missing: string[]; substitutions: Substitution[];
  coverage: number; exact: boolean; iba: boolean; balance: Balance;
  raw: number;
}
/** `scored` is false when My bar is empty: the UI must not show a score then (AC-HOME-4). */
export interface RankedMatch extends Match { display: number; scored: boolean }
export type ScoreBand = "great" | "good" | "partial";

export const WEIGHTS = { coverage: 100, missing: 25, substitution: 8, exact: 10, iba: 6, balance: 5 } as const;
/** Best possible raw score: full coverage, exact, IBA, perfect balance (= 121). Penalties never raise it. */
export const MAX_RAW = WEIGHTS.coverage + WEIGHTS.exact + WEIGHTS.iba + WEIGHTS.balance;

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

// Brand / form -> TheCocktailDB name.
const SYNONYMS: Record<string, string> = {
  tanqueray: "gin", bombay: "gin", "london dry gin": "gin",
  bacardi: "light rum", "white rum": "light rum",
  cointreau: "triple sec", "orange liqueur": "triple sec",
  coke: "coca-cola", cola: "coca-cola",
  limes: "lime", lemons: "lemon", oranges: "orange",
  "fresh limes": "lime", "simple syrup": "sugar syrup",
};
// A whole fruit or a staple on the bar implies these ingredient names.
const IMPLIES: Record<string, string[]> = {
  lime: ["lime juice", "lime peel"], lemon: ["lemon juice", "lemon peel"], orange: ["orange juice", "orange peel"],
  sugar: ["sugar syrup", "powdered sugar"],
};
// Category stand-ins: recipe ingredient -> acceptable things on the bar. Allowed, penalised, always shown.
const STAND_INS: Record<string, string[]> = {
  "blended whiskey": ["bourbon", "rye whiskey", "whiskey"],
  whiskey: ["bourbon", "blended whiskey", "rye whiskey"],
  "light rum": ["rum", "dark rum"],
  rum: ["light rum", "dark rum"],
};
const ALWAYS_OPTIONAL = new Set(["salt", "cherry", "maraschino cherry", "olive", "mint", "nutmeg", "cinnamon", "cinnamon stick", "orange peel", "lemon peel", "lime peel", "orange spiral", "lemon twist", "orange twist"]);
const GARNISH_MEASURE = /garnish|to taste|optional|slice|wedge|twist|peel|wheel|sprig/i;

const ROLE: Record<string, Role> = {
  tequila: "spirit", "light rum": "spirit", rum: "spirit", "dark rum": "spirit", gin: "spirit", vodka: "spirit", "blended whiskey": "spirit", bourbon: "spirit", whiskey: "spirit", "rye whiskey": "spirit", brandy: "spirit", cognac: "spirit",
  "triple sec": "liqueur", campari: "liqueur", "sweet vermouth": "liqueur", "amaretto": "liqueur", "coffee liqueur": "liqueur",
  "lime juice": "citrus", "lemon juice": "citrus",
  "powdered sugar": "sweet", sugar: "sweet", "sugar syrup": "sweet", honey: "sweet", "grenadine": "sweet",
  "soda water": "mixer", "tonic water": "mixer", "coca-cola": "mixer", "ginger beer": "mixer", "ginger ale": "mixer",
  salt: "rim",
};
const ML: Record<string, number> = { oz: 30, cl: 10, ml: 1, tsp: 5, tbsp: 15, dash: 1, dashes: 1, splash: 5, cup: 240, shot: 45, jigger: 45 };
const JUICE_OF: Record<string, number> = { lime: 30, lemon: 45, orange: 80 }; // yield of one whole fruit, ml (estimate)
const SUGAR_AS_SYRUP = 1.5; // 1 tsp powdered sugar sweetens like ~7.5 ml 1:1 syrup (estimate)

const frac = (s: string) => s.trim().split(/\s+/).reduce((t, p) => t + (p.includes("/") ? Number(p.split("/")[0]) / Number(p.split("/")[1]) : Number(p)), 0);

export function toMl(measure: string | null, ingredient: string): number | null {
  if (!measure || !measure.trim()) return null;
  const m = measure.trim().toLowerCase();
  const juice = m.match(/^juice of ([\d\s/]+)$/);
  if (juice) {
    const fruit = ingredient.toLowerCase().replace(/ juice$/, "");
    const y = JUICE_OF[fruit];
    return y === undefined ? null : Math.round(frac(juice[1] ?? "") * y * 10) / 10;
  }
  const unit = m.match(/^([\d\s/.]+)\s*([a-z]+)$/);
  const factor = unit ? ML[unit[2] ?? ""] : undefined;
  if (unit && factor !== undefined) return Math.round(frac(unit[1] ?? "") * factor * 10) / 10;
  return null;
}

export function canonical(name: string): string {
  const n = norm(name);
  return SYNONYMS[n] ?? n;
}

export function parseLines(d: DrinkRecord, staples: readonly string[] = []): Line[] {
  const stapleSet = new Set(staples.map(canonical));
  const out = new Map<string, Line>();
  for (let i = 1; i <= 15; i++) {
    const rawName = d[`strIngredient${i}`]?.trim();
    if (!rawName) continue;
    const measure = d[`strMeasure${i}`]?.trim() || null;
    let name = rawName;
    const lower = norm(rawName);
    if ((lower === "lime" || lower === "lemon" || lower === "orange") && measure && /^juice of/i.test(measure)) name = `${rawName} juice`;
    const key = norm(name);
    let role: Role = ROLE[key] ?? "other";
    const garnish = ALWAYS_OPTIONAL.has(key) || (!!measure && GARNISH_MEASURE.test(measure)) || (role === "other" && !!measure && /^\d+$/.test(measure) && out.size > 0 && /cherry|olive|mint/.test(key));
    if (garnish && role !== "rim") role = key === "salt" ? "rim" : "garnish";
    const required = !(garnish || stapleSet.has(key));
    const line: Line = { name, measure, ml: toMl(measure, name), role, required };
    const prev = out.get(key);
    if (!prev) out.set(key, line);
    else if (!prev.required && required) out.set(key, line); // same ingredient as juice and as garnish: required wins
  }
  return [...out.values()];
}

export function isIBA(d: DrinkRecord): boolean {
  return !!d.strIBA?.trim() || (d.strTags ?? "").split(",").some((t) => t.trim() === "IBA");
}

export function balance(lines: Line[]): Balance {
  const L = lines.filter((l) => l.required);
  const ml = (role: Role) => L.filter((l) => l.role === role).reduce((t, l) => t + (l.ml ?? 0), 0);
  const spirit = ml("spirit"), citrus = ml("citrus");
  const sweet = ml("liqueur") + L.filter((l) => l.role === "sweet").reduce((t, l) => t + (l.ml ?? 0) * (norm(l.name) === "powdered sugar" ? SUGAR_AS_SYRUP : 1), 0);
  if (!spirit || !citrus || L.some((l) => l.ml === null)) return { family: "unknown", ratio: "-", score: 0.5 };
  const s = spirit / citrus, w = sweet / citrus;
  const families = [
    { family: "sour 2:1:1", s: 2, w: 1 },
    { family: "dry sour ~3:1", s: 3, w: 0.5 },
    { family: "liqueur sour", s: 50 / 15, w: 20 / 15 },
  ];
  const ranked = families.map((f) => ({ ...f, dist: Math.hypot((s - f.s) / f.s, (w - f.w) / Math.max(f.w, 0.5)) })).sort((a, b) => a.dist - b.dist);
  const best = ranked[0];
  if (!best) return { family: "unknown", ratio: "-", score: 0.5 };
  return { family: best.family, ratio: `${s.toFixed(1)} : 1 : ${w.toFixed(2)}`, score: Math.max(0, Math.round((1 - best.dist) * 100) / 100) };
}

/** Expand My bar names: synonyms, then implications (a lime gives lime juice). */
export function expandBar(bar: readonly string[]): Set<string> {
  const have = new Set<string>();
  for (const b of bar) {
    const c = canonical(b);
    have.add(c);
    for (const x of IMPLIES[c] ?? []) have.add(x);
  }
  return have;
}

const round1 = (n: number) => Math.round(n * 10) / 10;

export function analyze(d: DrinkRecord, bar: readonly string[], opts: MatchOptions = {}): Match {
  const have = expandBar(bar);
  const lines = parseLines(d, opts.staples);
  const req = lines.filter((l) => l.required);
  const haveNames: string[] = [], missing: string[] = [], substitutions: Substitution[] = [];
  for (const l of req) {
    const key = norm(l.name);
    if (have.has(key)) { haveNames.push(l.name); continue; }
    const alt = (STAND_INS[key] ?? []).find((a) => have.has(a));
    if (alt) substitutions.push({ have: bar.find((b) => canonical(b) === alt) ?? alt, for: l.name });
    else missing.push(l.name);
  }
  const coverage = req.length === 0 ? 0 : (req.length - missing.length) / req.length;
  const exact = req.length > 0 && missing.length === 0;
  const iba = isIBA(d);
  const bal = balance(lines);
  const raw = WEIGHTS.coverage * coverage - WEIGHTS.missing * missing.length - WEIGHTS.substitution * substitutions.length
    + (exact ? WEIGHTS.exact : 0) + (iba ? WEIGHTS.iba : 0) + WEIGHTS.balance * bal.score;
  return {
    id: d.idDrink ?? "", name: d.strDrink ?? "",
    required: req.map((l) => l.name), optional: lines.filter((l) => !l.required).map((l) => l.name),
    have: haveNames, missing, substitutions, coverage, exact, iba, balance: bal, raw: round1(raw),
  };
}

export const rawScore = (d: DrinkRecord, bar: readonly string[], opts?: MatchOptions): number => analyze(d, bar, opts).raw;

/** 0-100 display score on the fixed scale: round(raw / MAX_RAW * 100), clamped (D8 follow-up). */
export function displayScore(raw: number): number {
  return Math.max(0, Math.min(100, Math.round((raw / MAX_RAW) * 100)));
}

/** Great >= 80, Good >= 40, otherwise Partial. */
export function scoreBand(display: number): ScoreBand {
  return display >= 80 ? "great" : display >= 40 ? "good" : "partial";
}

/** True when My bar has at least one non-blank item. With an empty bar the UI shows no score (AC-HOME-4). */
export function hasScore(bar: readonly string[]): boolean {
  return bar.some((b) => b.trim() !== "");
}

/** Rank by raw score (ties by name); attach the fixed-scale 0-100 display score. */
export function rankDrinks(drinks: readonly DrinkRecord[], bar: readonly string[], opts?: MatchOptions): RankedMatch[] {
  const scored = hasScore(bar);
  return drinks
    .map((d) => analyze(d, bar, opts))
    .map((m) => ({ ...m, display: displayScore(m.raw), scored }))
    .sort((a, b) => b.raw - a.raw || a.name.localeCompare(b.name));
}

export type AlcoholKind = "alcoholic" | "non-alcoholic" | "optional";
export interface AlcoholLabel { kind: AlcoholKind; text: string; icon: string }

/** Label from strAlcoholic: text plus an icon name, never colour alone. Unknown, null or empty values are shown as Alcoholic (safe side, D8). */
export function alcoholLabel(strAlcoholic: string | null | undefined): AlcoholLabel {
  const v = norm((strAlcoholic ?? "").replace(/-/g, " "));
  if (v === "non alcoholic") return { kind: "non-alcoholic", text: "Non-alcoholic", icon: "mocktail" };
  if (v === "optional alcohol") return { kind: "optional", text: "Alcohol optional", icon: "mocktail-optional" };
  return { kind: "alcoholic", text: "Alcoholic", icon: "alcohol" };
}

export const MOCKTAIL_NOTE = "A mocktail: no alcohol in the recipe.";
export const OPTIONAL_ALCOHOL_NOTE = "Alcohol is optional in this recipe; it works without.";
export const ALCOHOL_NOTE = "Please drink responsibly.";
export const NON_ALCOHOLIC_ALTERNATIVE = "Prefer no alcohol? Try a non-alcoholic pick.";

export function alcoholNote(strAlcoholic: string | null | undefined): string {
  const k = alcoholLabel(strAlcoholic).kind;
  return k === "non-alcoholic" ? MOCKTAIL_NOTE : k === "optional" ? OPTIONAL_ALCOHOL_NOTE : ALCOHOL_NOTE;
}
