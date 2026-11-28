// Shared helpers for the mixology examples: turn a raw TheCocktailDB record into clean lines with ml.
// Docs: ../docs/thecocktaildb-recipe-data.md
export type Raw = Record<string, string | null>;
export type Role = "spirit" | "liqueur" | "citrus" | "sweet" | "mixer" | "garnish" | "rim" | "other";
export type Line = { name: string; measure: string | null; ml: number | null; role: Role; required: boolean };

const ML: Record<string, number> = { oz: 30, cl: 10, ml: 1, tsp: 5, tbsp: 15, dash: 1, dashes: 1, splash: 5, cup: 240, shot: 45, jigger: 45 };
const JUICE_OF: Record<string, number> = { lime: 30, lemon: 45, orange: 80 };   // typical yield of one whole fruit, ml (inference)
const ROLE: Record<string, Role> = {
  tequila: "spirit", "light rum": "spirit", rum: "spirit", gin: "spirit", vodka: "spirit", "blended whiskey": "spirit", bourbon: "spirit", whiskey: "spirit",
  "triple sec": "liqueur", cointreau: "liqueur", "sweet vermouth": "liqueur", campari: "liqueur",
  "lime juice": "citrus", "lemon juice": "citrus", "powdered sugar": "sweet", sugar: "sweet", "sugar syrup": "sweet", "simple syrup": "sweet",
  "soda water": "mixer", "tonic water": "mixer", salt: "rim", cherry: "garnish", olive: "garnish", "mint": "garnish",
};

const num = (s: string) => s.trim().split(/\s+/).reduce((t, p) => t + (p.includes("/") ? (+p.split("/")[0] / +p.split("/")[1]) : +p), 0);

export function toMl(measure: string | null, ingredient: string): number | null {
  if (!measure || !measure.trim()) return null;
  const m = measure.trim().toLowerCase();
  const juice = m.match(/^juice of ([\d\s/]+)$/);
  if (juice) { const fruit = ingredient.toLowerCase().replace(/ juice$/, ""); return JUICE_OF[fruit] ? Math.round(num(juice[1]) * JUICE_OF[fruit] * 10) / 10 : null; }
  const unit = m.match(/^([\d\s/.]+)\s*([a-z]+)$/);
  if (unit && ML[unit[2]] !== undefined) return Math.round(num(unit[1]) * ML[unit[2]] * 10) / 10;
  return null;                                                        // "1", "1/2 slice", "top up": not a volume
}

export function lines(d: Raw): Line[] {
  const out: Line[] = []; const seen = new Set<string>();
  for (let i = 1; i <= 15; i++) {
    const rawName = d[`strIngredient${i}`]?.trim(); if (!rawName) continue;
    const measure = d[`strMeasure${i}`]?.trim() || null;
    let name = rawName; const lower = rawName.toLowerCase();
    if ((lower === "lime" || lower === "lemon") && measure?.toLowerCase().startsWith("juice of")) name = `${rawName} juice`;  // whole fruit used as juice
    const isGarnishMeasure = !!measure && /slice|wedge|twist|peel|wheel|garnish/i.test(measure);
    let role: Role = isGarnishMeasure ? "garnish" : ROLE[name.toLowerCase()] ?? "other";
    if (role === "other" && measure && /^\d+$/.test(measure) && seen.size > 0) role = "garnish";                    // e.g. Cherry "1"
    const key = `${name.toLowerCase()}|${role}`; if (seen.has(key)) continue; seen.add(key);
    out.push({ name, measure, ml: toMl(measure, name), role, required: !["garnish", "rim"].includes(role) });
  }
  return out;
}

export const isIBA = (d: Raw) => !!d.strIBA || (d.strTags ?? "").split(",").map(t => t.trim()).includes("IBA");
