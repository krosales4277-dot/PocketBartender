import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  ALCOHOL_NOTE, MAX_RAW, NON_ALCOHOLIC_ALTERNATIVE, WEIGHTS, alcoholLabel, alcoholNote, analyze, balance, canonical, displayScore, hasScore, isIBA,
  parseLines, rankDrinks, rawScore, scoreBand, toMl, type DrinkRecord,
} from "../../src/lib/match";

const load = (f: string) => (JSON.parse(readFileSync(new URL(`../fixtures/mixology/${f}`, import.meta.url), "utf8")) as { drinks: DrinkRecord[] }).drinks;
const margarita = load("lookup-11007.json")[0] as DrinkRecord;
const drinks = load("drinks.json");
/** Small synthetic recipe: pairs of [ingredient, measure]. */
const rec = (name: string, ings: [string, string | null][], extra: DrinkRecord = {}): DrinkRecord => {
  const r: DrinkRecord = { idDrink: name, strDrink: name, ...extra };
  ings.forEach(([n, m], i) => { r[`strIngredient${i + 1}`] = n; r[`strMeasure${i + 1}`] = m; });
  return r;
};
const byName = (n: string) => drinks.find((d) => d.strDrink === n) as DrinkRecord;

describe("measures", () => {
  it("converts oz, fractions, cl, juice-of and ignores non-volumes", () => {
    expect(toMl("1 1/2 oz ", "Tequila")).toBe(45);
    expect(toMl("2 cl", "Gin")).toBe(20);
    expect(toMl("Juice of 1/2", "Lime juice")).toBe(15);
    expect(toMl("top up", "Soda water")).toBeNull();
    expect(toMl(null, "Gin")).toBeNull();
  });
});

describe("parsing the recorded Margarita", () => {
  it("keeps three required lines; salt is an optional rim", () => {
    const l = parseLines(margarita);
    expect(l.filter((x) => x.required).map((x) => x.name)).toEqual(["Tequila", "Triple sec", "Lime juice"]);
    expect(l.find((x) => x.name === "Salt")?.required).toBe(false);
  });
  it("treats strTags IBA as IBA even when strIBA is null", () => {
    expect(isIBA({ strIBA: null, strTags: "IBA,Classic" })).toBe(true);
    expect(isIBA({ strIBA: "Contemporary Classics" })).toBe(true);
    expect(isIBA({ strIBA: null, strTags: "Sweet" })).toBe(false);
  });
  it("declared staples become optional", () => {
    const l = parseLines({ strIngredient1: "Gin", strMeasure1: "2 oz", strIngredient2: "Ice", strMeasure2: null }, ["Ice"]);
    expect(l.find((x) => x.name === "Ice")?.required).toBe(false);
  });
});

describe("synonyms and implications", () => {
  it("maps brands to TheCocktailDB names", () => {
    expect(canonical("Cointreau")).toBe("triple sec");
    expect(canonical("  Tanqueray ")).toBe("gin");
    expect(canonical("Coke")).toBe("coca-cola");
  });
  it("a whole lime gives lime juice; Cointreau gives triple sec", () => {
    const m = analyze(margarita, ["Tequila", "Cointreau", "Limes"]);
    expect(m.missing).toEqual([]);
    expect(m.exact).toBe(true);
  });
});

describe("Margarita worked example (docs/notes/scoring.md)", () => {
  const bar = ["Tequila", "Triple sec", "Lime juice"];
  it("balance of 45:30:15 ml is nearest the dry-sour template, score 0.5", () => {
    expect(balance(parseLines(margarita))).toEqual({ family: "dry sour ~3:1", ratio: "1.5 : 1 : 0.50", score: 0.5 });
  });
  it("raw = 100 + 10 + 6 + 5 x balance", () => {
    const m = analyze(margarita, bar);
    expect(m.raw).toBe(Math.round((116 + 5 * m.balance.score) * 10) / 10);
    expect(m.raw).toBe(118.5);
    expect(m.coverage).toBe(1);
    expect(m.iba).toBe(true);
  });
  it("display is on the fixed scale: 118.5 / 121 gives 98, whatever else is in the list", () => {
    expect(rankDrinks([margarita], bar)[0]?.display).toBe(98);
    expect(rankDrinks(drinks, bar).find((x) => x.name === "Margarita")?.display).toBe(98);
  });
});

describe("ranking", () => {
  const bar = ["Tequila", "Cointreau", "Limes", "Light rum", "Sugar", "Bourbon"];
  it("puts exact matches above near misses and explains substitutions", () => {
    const r = rankDrinks(drinks, bar);
    const sour = r.find((x) => x.name === "Whiskey Sour");
    expect(r[0]?.missing).toEqual([]);
    expect(sour?.missing).toEqual(["Lemon juice"]);
    expect(sour?.substitutions).toEqual([{ have: "Bourbon", for: "Blended whiskey" }]);
    expect(r.at(-1)?.name).toBe("Whiskey Sour");
  });
  it("sorts by raw and display never goes below 0 or above 100", () => {
    const r = rankDrinks(drinks, ["Water"]);
    for (const x of r) { expect(x.display).toBeGreaterThanOrEqual(0); expect(x.display).toBeLessThanOrEqual(100); }
    expect(r.map((x) => x.raw)).toEqual([...r.map((x) => x.raw)].sort((a, b) => b - a));
  });
  it("a missing ingredient costs more than any bonus", () => {
    expect(rawScore(byName("Whiskey Sour"), bar)).toBeLessThan(rawScore(margarita, bar) - 25);
  });
});

describe("fixed scale and bands", () => {
  it("weights and MAX_RAW are pinned (121 = 100 + 10 + 6 + 5)", () => {
    expect(WEIGHTS).toEqual({ coverage: 100, missing: 25, substitution: 8, exact: 10, iba: 6, balance: 5 });
    expect(MAX_RAW).toBe(121);
  });
  it("displayScore = round(raw / 121 * 100) clamped to 0..100", () => {
    expect(displayScore(121)).toBe(100);
    expect(displayScore(118.5)).toBe(98);
    expect(displayScore(60.5)).toBe(50);
    expect(displayScore(96.8)).toBe(80);
    expect(displayScore(96)).toBe(79);
    expect(displayScore(0.6)).toBe(0);
    expect(displayScore(0.7)).toBe(1);
    expect(displayScore(-30)).toBe(0);
    expect(displayScore(500)).toBe(100);
  });
  it("a drink's score does not change with the rest of the list", () => {
    const g = rec("Gin only", [["Gin", "2 oz"]]);
    const alone = rankDrinks([g], ["Gin"])[0]?.display;
    expect(rankDrinks([g, margarita], ["Gin", "Tequila", "Triple sec", "Lime juice"]).find((x) => x.name === "Gin only")?.display).toBe(alone);
  });
  it("bands: Great >= 80, Good >= 40, Partial below", () => {
    expect(scoreBand(100)).toBe("great");
    expect(scoreBand(80)).toBe("great");
    expect(scoreBand(79)).toBe("good");
    expect(scoreBand(40)).toBe("good");
    expect(scoreBand(39)).toBe("partial");
    expect(scoreBand(0)).toBe("partial");
  });
});

describe("empty My bar shows no score (AC-HOME-4)", () => {
  it("hasScore is false for an empty or blank bar", () => {
    expect(hasScore([])).toBe(false);
    expect(hasScore(["", "   "])).toBe(false);
    expect(hasScore(["Gin"])).toBe(true);
  });
  it("rankDrinks flags every row as unscored when the bar is empty", () => {
    expect(rankDrinks(drinks, []).every((r) => r.scored === false)).toBe(true);
    expect(rankDrinks(drinks, ["Gin"]).every((r) => r.scored === true)).toBe(true);
  });
});

describe("pinned weights (exact raw values)", () => {
  const three = rec("Three", [["Gin", "2 oz"], ["Vodka", "1 oz"], ["Rum", "1 oz"]]); // no citrus: balance neutral 0.5 = 2.5
  it("one missing of three: 66.7 coverage - 25 + 2.5 = 44.2", () => {
    const m = analyze(three, ["Gin", "Vodka"]);
    expect(m.missing).toEqual(["Rum"]);
    expect(m.raw).toBe(44.2);
  });
  it("two missing of three: 33.3 - 50 + 2.5 = -14.2, and the display clamps to 0", () => {
    expect(analyze(three, ["Gin"]).raw).toBe(-14.2);
    expect(rankDrinks([three], ["Gin"])[0]?.display).toBe(0);
  });
  it("a drink you can fully make: 100 + 10 exact + 2.5 balance = 112.5", () => {
    expect(analyze(three, ["Gin", "Vodka", "Rum"]).raw).toBe(112.5);
  });
  it("one substitution costs exactly 8 and still counts as covered", () => {
    const d = rec("Sub", [["Blended whiskey", "2 oz"], ["Vodka", "1 oz"]]);
    const base = analyze(d, ["Blended whiskey", "Vodka"]).raw;
    const sub = analyze(d, ["Bourbon", "Vodka"]);
    expect(base).toBe(112.5);
    expect(sub.substitutions).toEqual([{ have: "Bourbon", for: "Blended whiskey" }]);
    expect(sub.coverage).toBe(1);
    expect(sub.raw).toBe(104.5);
  });
  it("IBA adds exactly 6 (strIBA or the IBA tag)", () => {
    expect(analyze(rec("I", [["Gin", "2 oz"]], { strIBA: "Unforgettables" }), ["Gin"]).raw).toBe(118.5);
    expect(analyze(rec("I", [["Gin", "2 oz"]], { strTags: "IBA" }), ["Gin"]).raw).toBe(118.5);
    expect(analyze(rec("I", [["Gin", "2 oz"]]), ["Gin"]).raw).toBe(112.5);
  });
  it("a perfect sour that is IBA reaches exactly MAX_RAW and displays 100", () => {
    const d = rec("Perfect", [["Gin", "60 ml"], ["Lime juice", "30 ml"], ["Sugar syrup", "30 ml"]], { strTags: "IBA" });
    const m = analyze(d, ["Gin", "Lime juice", "Sugar syrup"]);
    expect(m.balance.score).toBe(1);
    expect(m.raw).toBe(121);
    expect(rankDrinks([d], ["Gin", "Lime juice", "Sugar syrup"])[0]?.display).toBe(100);
  });
  it("a drink with no required ingredients has coverage 0 and is never exact", () => {
    const d = rec("Garnish only", [["Mint", null], ["Salt", null]]);
    const m = analyze(d, ["Gin"]);
    expect(m.required).toEqual([]);
    expect(m.coverage).toBe(0);
    expect(m.exact).toBe(false);
    expect(m.raw).toBe(2.5);
  });
  it("ties on raw sort by name, whatever the input order", () => {
    const a = rec("Alpha", [["Gin", "2 oz"]]);
    const z = rec("Zed", [["Gin", "2 oz"]]);
    expect(rankDrinks([z, a], ["Gin"]).map((x) => x.name)).toEqual(["Alpha", "Zed"]);
    expect(rankDrinks([a, z], ["Gin"]).map((x) => x.name)).toEqual(["Alpha", "Zed"]);
  });
  it("higher raw sorts first even when the name sorts later", () => {
    const a = rec("Alpha", [["Gin", "2 oz"], ["Rum", "1 oz"]]);
    const z = rec("Zed", [["Gin", "2 oz"]]);
    expect(rankDrinks([a, z], ["Gin"]).map((x) => x.name)).toEqual(["Zed", "Alpha"]);
  });
});

describe("balance", () => {
  it("is neutral 0.5 when a measure is unparseable", () => {
    expect(balance(parseLines({ strIngredient1: "Gin", strMeasure1: "top up", strIngredient2: "Lime juice", strMeasure2: "1 oz" })).score).toBe(0.5);
  });
});

describe("responsible-drinking labels", () => {
  it("labels from strAlcoholic with text and icon", () => {
    expect(alcoholLabel("Alcoholic")).toMatchObject({ kind: "alcoholic", text: "Alcoholic" });
    expect(alcoholLabel("Non alcoholic")).toMatchObject({ kind: "non-alcoholic", text: "Non-alcoholic" });
    expect(alcoholLabel("Optional alcohol")).toMatchObject({ kind: "optional", text: "Alcohol optional" });
  });
  it("unknown, null, undefined and empty values are shown as Alcoholic (safe side)", () => {
    for (const v of [null, undefined, "", "   ", "???"]) expect(alcoholLabel(v)).toMatchObject({ kind: "alcoholic", text: "Alcoholic" });
  });
  it("normalises hyphens, case and whitespace", () => {
    for (const v of ["Non alcoholic", "Non-alcoholic", "  non  alcoholic ", "NON-ALCOHOLIC"]) expect(alcoholLabel(v).kind).toBe("non-alcoholic");
    for (const v of ["Optional alcohol", " optional-alcohol "]) expect(alcoholLabel(v).kind).toBe("optional");
  });
  it("each label carries an icon name (never colour alone)", () => {
    expect(new Set([alcoholLabel("Alcoholic").icon, alcoholLabel("Non alcoholic").icon, alcoholLabel("Optional alcohol").icon]).size).toBe(3);
  });
  it("notes use the agreed wording and make no health claims", () => {
    expect(ALCOHOL_NOTE).toBe("Please drink responsibly.");
    expect(NON_ALCOHOLIC_ALTERNATIVE).toBe("Prefer no alcohol? Try a non-alcoholic pick.");
    expect(alcoholNote("Alcoholic")).toBe(ALCOHOL_NOTE);
    expect(alcoholNote("Non alcoholic")).toMatch(/no alcohol/);
    expect(alcoholNote("Optional alcohol")).toMatch(/optional/);
    for (const t of [ALCOHOL_NOTE, NON_ALCOHOLIC_ALTERNATIVE, alcoholNote("Non alcoholic"), alcoholNote("Optional alcohol")]) expect(t).not.toMatch(/mocktail version|healthy|health|safe/i);
  });
});
