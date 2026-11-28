import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { alcoholLabel, alcoholNote, analyze, balance, canonical, displayScore, isIBA, parseLines, rankDrinks, rawScore, toMl, type DrinkRecord } from "../../src/lib/match";

const load = (f: string) => (JSON.parse(readFileSync(new URL(`../fixtures/mixology/${f}`, import.meta.url), "utf8")) as { drinks: DrinkRecord[] }).drinks;
const margarita = load("lookup-11007.json")[0] as DrinkRecord;
const drinks = load("drinks.json");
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
  it("display of the best drink is 100", () => {
    expect(rankDrinks([margarita], bar)[0]?.display).toBe(100);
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
  it("displayScore guards zero and negative max", () => {
    expect(displayScore(50, 100)).toBe(50);
    expect(displayScore(-30, 100)).toBe(0);
    expect(displayScore(10, 0)).toBe(0);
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
  it("unknown or missing values are treated as alcoholic", () => {
    expect(alcoholLabel(null).kind).toBe("alcoholic");
    expect(alcoholLabel("???").kind).toBe("alcoholic");
  });
  it("notes are free of health claims and mention mocktails", () => {
    expect(alcoholNote("Non alcoholic")).toMatch(/mocktail/i);
    expect(alcoholNote("Alcoholic")).toMatch(/legal drinking age/);
  });
});
