// Example 3: a balance tie-breaker (0..1) from the classic templates in ../docs/balance-and-ratios.md.
// Never used to change a recipe. Run: node 03-balance.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { lines, type Raw } from "./recipe.ts";

const SUGAR_TSP_AS_SYRUP_ML = 1.5;      // 1 tsp (5 ml) powdered sugar ≈ 7.5 ml 1:1 syrup in sweetness (inference)

export function balance(d: Raw): { family: string; ratio: string; score: number } {
  const L = lines(d).filter(l => l.required);
  const ml = (role: string) => L.filter(l => l.role === role).reduce((t, l) => t + (l.ml ?? 0), 0);
  const spirit = ml("spirit"), citrus = ml("citrus");
  const sweet = ml("liqueur") + L.filter(l => l.role === "sweet").reduce((t, l) => t + (l.ml ?? 0) * (l.name === "Powdered sugar" ? SUGAR_TSP_AS_SYRUP_ML : 1), 0);
  if (!spirit || !citrus || L.some(l => l.ml === null)) return { family: "unknown", ratio: "-", score: 0.5 };   // neutral, no penalty
  const s = spirit / citrus, w = sweet / citrus;
  // Targets (spirit:citrus, sweet:citrus) from the templates
  const families = [
    { family: "sour 2:1:1", s: 2, w: 1 },
    { family: "dry sour ~3:1", s: 3, w: 0.5 },
    { family: "liqueur sour", s: 50 / 15, w: 20 / 15 },
  ];
  const best = families.map(f => ({ ...f, dist: Math.hypot((s - f.s) / f.s, (w - f.w) / Math.max(f.w, 0.5)) })).sort((a, b) => a.dist - b.dist)[0];
  return { family: best.family, ratio: `${s.toFixed(1)} : 1 : ${w.toFixed(2)}`, score: Math.max(0, Math.round((1 - best.dist) * 100) / 100) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { drinks } = JSON.parse(readFileSync(new URL("./fixtures/drinks.json", import.meta.url), "utf8")) as { drinks: Raw[] };
  const out = Object.fromEntries(drinks.map(d => [d.strDrink, balance(d)]));
  console.table(out);
  assert.equal(out["Daiquiri"].family, "dry sour ~3:1");             // 45 rum : 15 lime ≈ 3:1
  assert.ok(out["Daiquiri"].score > 0.6);
  assert.ok(out["Margarita"].score >= 0 && out["Margarita"].score <= 1);
  assert.deepEqual(balance({ strIngredient1: "Gin", strMeasure1: "top up", strIngredient2: "Lime juice", strMeasure2: "1 oz" }), { family: "unknown", ratio: "-", score: 0.5 }, "unparseable → neutral");
  console.log("PASS 03-balance: real recipes scored against classic templates; unparseable recipes neutral");
}
