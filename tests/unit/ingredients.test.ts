import { describe, expect, it } from "vitest";
import { ALWAYS_OPTIONAL, SYNONYMS, canonical as canonicalFromIngredients, expandBar as expandFromIngredients } from "../../src/lib/ingredients";
import { analyze, canonical, expandBar, rankDrinks, type DrinkRecord } from "../../src/lib/match";

const rec = (name: string, ings: [string, string | null][]): DrinkRecord => {
  const r: DrinkRecord = { idDrink: name, strDrink: name };
  ings.forEach(([n, m], i) => { r[`strIngredient${i + 1}`] = n; r[`strMeasure${i + 1}`] = m; });
  return r;
};

// [what the user types or a recipe says, TheCocktailDB name]
const CASES: [string, string][] = [
  ["Tanqueray", "gin"], ["Bombay", "gin"], ["London dry gin", "gin"],
  ["Bacardi", "light rum"], ["White rum", "light rum"],
  ["Cointreau", "triple sec"], ["Orange liqueur", "triple sec"],
  ["Coke", "coca-cola"], ["Cola", "coca-cola"],
  ["Limes", "lime"], ["Lemons", "lemon"], ["Oranges", "orange"], ["Fresh limes", "lime"],
  ["Simple syrup", "sugar syrup"],
  ["Whisky", "whiskey"], ["Scotch whisky", "scotch"], ["Bourbon whiskey", "bourbon"],
  ["Club soda", "soda water"], ["Seltzer", "soda water"],
  ["Egg whites", "egg white"],
  ["White vermouth", "dry vermouth"], ["Red vermouth", "sweet vermouth"],
  ["Tonic", "tonic water"],
  ["Ginger-beer", "ginger beer"], ["Gingerbeer", "ginger beer"], ["Ginger beer (non alcoholic)", "ginger beer"],
  ["Angostura", "angostura bitters"],
  ["Cane sugar", "sugar"], ["Caster sugar", "sugar"], ["Castor sugar", "sugar"],
];
// Garnish names are never required, so their effect is on the recipe side: they must not cost a drink points.
const GARNISH_CASES: [string, string][] = [["Cherries", "cherry"], ["Olives", "olive"], ["Mint leaves", "mint"]];

describe("synonym table", () => {
  it("every SYNONYMS entry has a test case below", () => {
    const tested = new Set([...CASES, ...GARNISH_CASES].map(([s]) => s.toLowerCase()));
    expect(Object.keys(SYNONYMS).filter((k) => !tested.has(k))).toEqual([]);
  });
  it("match.ts re-exports the same canonical and expandBar", () => {
    expect(canonical).toBe(canonicalFromIngredients);
    expect(expandBar).toBe(expandFromIngredients);
  });
  it.each(CASES)("a bar item %s counts as %s and ranks the drink above one missing it", (typed, target) => {
    expect(canonical(typed)).toBe(target);
    expect(canonical(`  ${typed.toUpperCase()}  `)).toBe(target);
    const wanted = rec("Wanted", [[target, "1 oz"], ["Vodka", "1 oz"]]);
    const other = rec("Other", [["Rum", "1 oz"], ["Vodka", "1 oz"]]);
    const withSynonym = rankDrinks([other, wanted], [typed, "Vodka"]);
    expect(withSynonym[0]?.name).toBe("Wanted");
    expect(withSynonym[0]?.missing).toEqual([]);
    const without = analyze(wanted, ["Vodka"]);
    expect(without.missing).toEqual([target]);
    expect(withSynonym[0]?.raw).toBeGreaterThan(without.raw);
  });
  it.each(CASES)("a recipe line %s is read as %s", (typed, target) => {
    const d = rec("Spelled", [[typed, "1 oz"], ["Vodka", "1 oz"]]);
    expect(analyze(d, [target, "Vodka"]).missing).toEqual([]);
  });
  it.each(GARNISH_CASES)("a recipe garnish %s is optional (same as %s) and costs nothing", (typed, target) => {
    expect(ALWAYS_OPTIONAL.has(target)).toBe(true);
    expect(canonical(typed)).toBe(target);
    const m = analyze(rec("Garnished", [["Vodka", "2 oz"], [typed, "1"]]), ["Vodka"]);
    expect(m.required).toEqual(["Vodka"]);
    expect(m.optional).toEqual([typed]);
    expect(m.exact).toBe(true);
  });
  it("ginger beer variants and tonic now satisfy mixers in ranking", () => {
    const mule = rec("Mule", [["Vodka", "2 oz"], ["Ginger beer", "4 oz"]]);
    expect(analyze(mule, ["Vodka", "Gingerbeer"]).exact).toBe(true);
  });
});
