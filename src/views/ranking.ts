// Ranks recipes against My bar with Lou's functions (src/lib/match.ts). Scoring runs in the browser.
import { rankDrinks, alcoholLabel, type RankedMatch } from "../lib/match";
import { STAPLES } from "../lib/bar";
import { toDrinkRecord, type Recipe } from "../shared/contracts/drinks";
import type { CardContext } from "./components";

export interface RankedRecipe { recipe: Recipe; match: RankedMatch }

export const staplesFor = (on: boolean): readonly string[] => (on ? STAPLES : []);

/** Rank, keeping the list's own order when My bar is empty (no score then). */
export function rankRecipes(recipes: readonly Recipe[], bar: readonly string[], staplesOn: boolean): RankedRecipe[] {
  const ranked = rankDrinks(recipes.map(toDrinkRecord), bar, { staples: staplesFor(staplesOn) });
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const out = ranked.flatMap((m) => { const r = byId.get(m.id); return r ? [{ recipe: r, match: m }] : []; });
  if (bar.some((b) => b.trim() !== "")) return out;
  const order = new Map(recipes.map((r, i) => [r.id, i]));
  return out.sort((a, b) => (order.get(a.recipe.id) ?? 0) - (order.get(b.recipe.id) ?? 0));
}

/** "Mocktails only": strictly non-alcoholic ("Alcohol optional" recipes usually contain a spirit). */
export const isMocktail = (r: Recipe): boolean => alcoholLabel(r.alcoholic).kind === "non-alcoholic";

/** Non-alcoholic recipes, best match for My bar first (same order every time; list order when My bar is empty). */
export const nonAlcoholicOf = (recipes: readonly Recipe[], bar: readonly string[], staplesOn: boolean): Recipe[] =>
  rankRecipes(recipes.filter(isMocktail), bar, staplesOn).map((r) => r.recipe);

export function cardContext(item: RankedRecipe, bar: readonly string[], staplesOn: boolean, nonAlc: readonly Recipe[], source?: "classics" | "popular"): CardContext {
  return { bar, staples: staplesFor(staplesOn), nonAlcoholic: nonAlc, match: item.match, ...(source ? { source } : {}) };
}
