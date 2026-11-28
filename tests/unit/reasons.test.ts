import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { DrinkRecord } from "../../src/lib/match";
import { reasons } from "../../src/lib/reasons";

const load = (f: string) => (JSON.parse(readFileSync(new URL(`../fixtures/mixology/${f}`, import.meta.url), "utf8")) as { drinks: DrinkRecord[] }).drinks;
const margarita = load("lookup-11007.json")[0] as DrinkRecord;
const sour = load("drinks.json").find((d) => d.strDrink === "Whiskey Sour") as DrinkRecord;

describe("reasons", () => {
  it("states what you have and the IBA status for a full match", () => {
    const r = reasons(margarita, ["Tequila", "Triple sec", "Lime juice"]);
    expect(r).toContain("You have all 3 required ingredients");
    expect(r).toContain("IBA official cocktail");
    expect(r).toContain("Nice to have: Salt");
  });
  it("lists the missing ingredient", () => {
    expect(reasons(margarita, ["Tequila", "Lime juice"])).toContain("Missing: Triple sec");
  });
  it("shows substitutions and never hides them", () => {
    const r = reasons(sour, ["Bourbon", "Lemon juice", "Sugar"]);
    expect(r).toContain("Substitution: Bourbon for Blended whiskey");
  });
  it("only contains statements built from data (no weather, no popularity)", () => {
    const text = reasons(margarita, ["Tequila"]).join(" ");
    expect(text).not.toMatch(/weather|popular|trending|rain|sunny/i);
  });
  it("does not claim IBA when neither strIBA nor the tag is set", () => {
    expect(reasons({ idDrink: "1", strDrink: "X", strIngredient1: "Gin", strMeasure1: "2 oz" }, ["Gin"])).not.toContain("IBA official cocktail");
  });
});
