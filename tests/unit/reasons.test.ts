import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyze, type DrinkRecord } from "../../src/lib/match";
import { reasons } from "../../src/lib/reasons";

const load = (f: string) => (JSON.parse(readFileSync(new URL(`../fixtures/mixology/${f}`, import.meta.url), "utf8")) as { drinks: DrinkRecord[] }).drinks;
const margarita = load("lookup-11007.json")[0] as DrinkRecord;
const sour = load("drinks.json").find((d) => d.strDrink === "Whiskey Sour") as DrinkRecord;
const rec = (name: string, ings: [string, string | null][], extra: DrinkRecord = {}): DrinkRecord => {
  const r: DrinkRecord = { idDrink: name, strDrink: name, ...extra };
  ings.forEach(([n, m], i) => { r[`strIngredient${i + 1}`] = n; r[`strMeasure${i + 1}`] = m; });
  return r;
};
const keys = (r: { key: string }[]) => r.map((x) => x.key);
const sourBar = ["Gin", "Lime juice", "Sugar syrup"];
const perfectSour = (extra: DrinkRecord = {}) => rec("Perfect", [["Gin", "60 ml"], ["Lime juice", "30 ml"], ["Sugar syrup", "30 ml"]], extra);

describe("reasons (structured keys, copy.md why.<key>)", () => {
  it("full match: allHave then iba; no Nice to have or Missing lines", () => {
    const r = reasons(margarita, ["Tequila", "Triple sec", "Lime juice"]);
    expect(r).toEqual([{ key: "allHave", params: {} }, { key: "iba", params: {} }]);
  });
  it("exactly one missing ingredient gives missingOne with its name, not allHave", () => {
    expect(reasons(margarita, ["Tequila", "Lime juice"])).toEqual([{ key: "missingOne", params: { name: "Triple sec" } }, { key: "iba", params: {} }]);
  });
  it("two or more missing give missingFew with a = have and b = required", () => {
    expect(reasons(rec("Three", [["Gin", "2 oz"], ["Vodka", "1 oz"], ["Rum", "1 oz"]]), ["Gin"])).toEqual([{ key: "missingFew", params: { a: 1, b: 3 } }]);
  });
  it("missingFew counts substitutions in a (have + substitutions)", () => {
    const d = rec("Four", [["Blended whiskey", "2 oz"], ["Vodka", "1 oz"], ["Rum", "1 oz"], ["Tequila", "1 oz"]]);
    const r = reasons(d, ["Bourbon", "Vodka"]);
    expect(r[0]).toEqual({ key: "missingFew", params: { a: 2, b: 4 } });
    expect(r[1]).toEqual({ key: "substitution", params: { have: "Bourbon", need: "Blended whiskey" } });
  });
  it("substitution is shown and allHave is not shown alongside it", () => {
    const r = reasons(sour, ["Bourbon", "Lemon juice", "Sugar"]);
    expect(keys(r)).not.toContain("allHave");
    expect(r[0]).toEqual({ key: "substitution", params: { have: "Bourbon", need: "Blended whiskey" } });
  });
  it("order is allHave, missingOne, missingFew, substitution, iba, balance, classic, popular, pairing; max 3", () => {
    const all = reasons(perfectSour({ strTags: "IBA" }), sourBar, { source: "popular", pairing: "bright and citrusy" });
    expect(keys(all)).toEqual(["allHave", "iba", "balance"]);
    const noIba = reasons(perfectSour(), sourBar, { source: "popular", pairing: "bright and citrusy" });
    expect(keys(noIba)).toEqual(["allHave", "balance", "popular"]);
    const pair = reasons(rec("P", [["Gin", "2 oz"]]), ["Gin"], { source: "classics", pairing: "x" });
    expect(keys(pair)).toEqual(["allHave", "classic", "pairing"]);
    expect(reasons(perfectSour({ strTags: "IBA" }), sourBar, { source: "popular", pairing: "x" })).toHaveLength(3);
  });
  it("source classics suppresses iba and adds classic; popular keeps iba and adds popular", () => {
    expect(keys(reasons(margarita, ["Tequila", "Triple sec", "Lime juice"], { source: "classics" }))).toEqual(["allHave", "classic"]);
    expect(keys(reasons(margarita, ["Tequila", "Triple sec", "Lime juice"], { source: "popular" }))).toEqual(["allHave", "iba", "popular"]);
    expect(keys(reasons(margarita, ["Tequila", "Triple sec", "Lime juice"]))).not.toContain("classic");
  });
  it("pairing carries the supplied reason and is dropped when not given", () => {
    expect(reasons(rec("P", [["Gin", "2 oz"]]), ["Gin"], { pairing: "cuts through fried food" })[1]).toEqual({ key: "pairing", params: { reason: "cuts through fried food" } });
    expect(keys(reasons(rec("P", [["Gin", "2 oz"]]), ["Gin"]))).not.toContain("pairing");
  });
  it("does not claim iba when neither strIBA nor the tag is set", () => {
    expect(keys(reasons(rec("X", [["Gin", "2 oz"]]), ["Gin"]))).not.toContain("iba");
  });
  it("has no preference or weather keys", () => {
    const text = JSON.stringify(reasons(margarita, ["Tequila"]));
    expect(text).not.toMatch(/preference|weather|trending|rain|sunny/i);
  });
});

describe("balance reason", () => {
  const sweet = (gin: string) => rec("B", [["Gin", gin], ["Lime juice", "30 ml"], ["Sugar syrup", "30 ml"]]);
  it("is shown when the score is exactly 0.6 and hidden at 0.58", () => {
    expect(analyze(sweet("36 ml"), sourBar).balance.score).toBe(0.6);
    expect(keys(reasons(sweet("36 ml"), sourBar))).toContain("balance");
    expect(analyze(sweet("35 ml"), sourBar).balance.score).toBe(0.58);
    expect(keys(reasons(sweet("35 ml"), sourBar))).not.toContain("balance");
  });
  it("is hidden when the family is unknown (an unparseable measure)", () => {
    const d = rec("U", [["Gin", "top up"], ["Lime juice", "30 ml"], ["Sugar syrup", "30 ml"]]);
    expect(analyze(d, sourBar).balance.family).toBe("unknown");
    expect(keys(reasons(d, sourBar))).not.toContain("balance");
  });
  it("uses display names for the templates", () => {
    const tmpl = (d: DrinkRecord, bar: string[]) => reasons(d, bar).find((x) => x.key === "balance")?.params.template;
    expect(tmpl(perfectSour(), sourBar)).toBe("sour");
    expect(tmpl(rec("D", [["Gin", "90 ml"], ["Lime juice", "30 ml"], ["Sugar syrup", "15 ml"]]), sourBar)).toBe("dry sour");
    expect(tmpl(rec("L", [["Tequila", "50 ml"], ["Lime juice", "15 ml"], ["Triple sec", "20 ml"]]), ["Tequila", "Lime juice", "Triple sec"])).toBe("liqueur sour");
  });
});

describe("reasons with an empty bar (AC-HOME-4)", () => {
  it("gives no allHave, missingOne, missingFew or substitution when nothing is on the bar", () => {
    for (const bar of [[], ["  "]]) {
      for (const d of [margarita, sour, rec("Three", [["Gin", "2 oz"], ["Vodka", "1 oz"], ["Rum", "1 oz"]])]) {
        const k = keys(reasons(d, bar));
        for (const banned of ["allHave", "missingOne", "missingFew", "substitution"]) expect(k).not.toContain(banned);
      }
    }
  });
  it("still gives iba and the source reason", () => {
    expect(keys(reasons(margarita, [], { source: "classics" }))).toContain("classic");
    expect(keys(reasons(margarita, []))).toContain("iba");
  });
});
