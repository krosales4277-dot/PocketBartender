// Example 1: turn a real TheCocktailDB lookup response into our Recipe shape without inventing anything:
// pair strIngredientN with strMeasureN in order, trim, skip null/empty, keep blank measures blank,
// and treat `{"drinks": null}` as "not found".
// Source notes: ../docs/thecocktaildb-api.md
// Run: node 01-cocktaildb-lookup-to-recipe.ts   (uses the recorded fixture; no network)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";

const Drink = z.object({
  idDrink: z.string(),
  strDrink: z.string(),
  strAlcoholic: z.string().nullable(),
  strGlass: z.string().nullable(),
  strInstructions: z.string().nullable(),
  strDrinkThumb: z.string().url().nullable(),
}).passthrough();
const Lookup = z.object({ drinks: z.array(Drink).nullable() });

export type Recipe = { id: string; name: string; alcoholic: string | null; glass: string | null; instructions: string; image: string | null;
  ingredients: { name: string; measure: string | null }[]; source: string };

export function toRecipe(raw: unknown): Recipe | null {
  const parsed = Lookup.parse(raw);
  const d = parsed.drinks?.[0];
  if (!d) return null;                                               // not found: never fill the gap
  const ingredients: Recipe["ingredients"] = [];
  for (let i = 1; i <= 15; i++) {
    const name = (d[`strIngredient${i}`] as string | null | undefined)?.trim();
    if (!name) continue;
    const measure = (d[`strMeasure${i}`] as string | null | undefined)?.trim() || null;
    ingredients.push({ name, measure });
  }
  return { id: d.idDrink, name: d.strDrink, alcoholic: d.strAlcoholic, glass: d.strGlass,
    instructions: d.strInstructions ?? "", image: d.strDrinkThumb ? `${d.strDrinkThumb}/medium` : null,
    ingredients, source: `https://www.thecocktaildb.com/drink/${d.idDrink}` };
}

// --- prove it ---
const raw = JSON.parse(readFileSync(new URL("./fixtures/cocktaildb-lookup-11007.json", import.meta.url), "utf8"));
const r = toRecipe(raw)!;
assert.equal(r.name, "Margarita");
assert.equal(r.alcoholic, "Alcoholic");
assert.ok(r.ingredients.length >= 3 && r.ingredients.every(x => x.name === x.name.trim()));
assert.ok(r.ingredients.some(x => x.name === "Tequila"));
assert.ok(r.image?.endsWith("/medium"));
assert.equal(toRecipe({ drinks: null }), null, "not found stays not found");
assert.throws(() => toRecipe({ error: "bad" }), "unexpected shape is rejected, not guessed");
console.log(`PASS 01-cocktaildb-lookup-to-recipe: ${r.name}, ${r.ingredients.map(i => `${i.measure ?? "—"} ${i.name}`).join(", ")}`);
