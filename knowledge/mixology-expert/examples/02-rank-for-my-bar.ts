// Example 2: rank real recipes for what a person has, using the project formula
// 100·coverage − 25·missing − 8·substitutions + 10·exact + 6·IBA + 5·balance. Run: node 02-rank-for-my-bar.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lines, isIBA, type Raw } from "./recipe.ts";
import { balance } from "./03-balance.ts";

// Brand/form → TheCocktailDB name, and allowed stand-ins (always shown to the user).
const SYNONYM: Record<string, string> = { cointreau: "Triple sec", "bacardi": "Light rum", "fresh limes": "Lime juice", limes: "Lime juice", lemons: "Lemon juice", "simple syrup": "Powdered sugar", sugar: "Powdered sugar" };
const STAND_IN: Record<string, string[]> = { "Blended whiskey": ["Bourbon", "Rye whiskey", "Whiskey"], "Light rum": ["White rum", "Rum"] };

export function rank(bar: string[], drinks: Raw[]) {
  const have = new Set(bar.map(b => SYNONYM[b.toLowerCase()] ?? b));
  return drinks.map(d => {
    const req = lines(d).filter(l => l.required);
    const missing: string[] = [], subs: string[] = [];
    for (const l of req) {
      if (have.has(l.name)) continue;
      const alt = (STAND_IN[l.name] ?? []).find(a => have.has(a));
      if (alt) subs.push(`${alt} for ${l.name}`); else missing.push(l.name);
    }
    const coverage = (req.length - missing.length) / req.length;
    const score = 100 * coverage - 25 * missing.length - 8 * subs.length + (missing.length === 0 ? 10 : 0) + (isIBA(d) ? 6 : 0) + 5 * balance(d).score;
    return { name: d.strDrink!, score: Math.round(score * 10) / 10, missing, subs };
  }).sort((a, b) => b.score - a.score);
}

const { drinks } = JSON.parse(readFileSync(new URL("./fixtures/drinks.json", import.meta.url), "utf8")) as { drinks: Raw[] };
const r = rank(["Tequila", "Cointreau", "Limes", "Light rum", "Sugar", "Bourbon"], drinks);
console.table(r);
// Both Daiquiri and Margarita are exact matches (Cointreau → Triple sec, Limes → Lime juice), so the balance
// tie-breaker decides: TheCocktailDB's Margarita is lime-heavy (45:30:15 ml) versus the liqueur-sour template
// (50:15:20), while its Daiquiri (45:15 + sugar) sits right on the dry-sour template.
assert.deepEqual(r.map(x => x.name), ["Daiquiri", "Margarita", "Whiskey Sour"]);
assert.deepEqual(r[0].missing, []); assert.deepEqual(r[1].missing, []);
assert.deepEqual(r[2].missing, ["Lemon juice"]);                     // limes don't make lemon juice
assert.deepEqual(r[2].subs, ["Bourbon for Blended whiskey"], "substitution shown, never silent");
assert.ok(r[1].score > r[2].score + 25, "a missing ingredient costs more than any bonus");
console.log("PASS 02-rank-for-my-bar: exact matches first; missing and substitutions explained");
