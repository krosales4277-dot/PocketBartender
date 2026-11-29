import { describe, expect, it } from "vitest";
import { allergensFor, allergensForName } from "../../src/lib/allergens";

describe("allergen keywords", () => {
  it("Baileys triggers dairy; Egg white triggers egg; Orgeat and Amaretto trigger nuts", () => {
    expect(allergensForName("Baileys irish cream")).toEqual(["dairy"]);
    expect(allergensForName("Baileys")).toEqual(["dairy"]);
    expect(allergensForName("Egg white")).toEqual(["egg"]);
    expect(allergensForName("Orgeat syrup")).toEqual(["nuts"]);
    expect(allergensForName("Orgeat")).toEqual(["nuts"]);
    expect(allergensForName("Amaretto")).toEqual(["nuts"]);
  });
  it("Worcestershire sauce triggers fish", () => {
    expect(allergensForName("Worcestershire sauce")).toEqual(["fish"]);
    expect(allergensForName("worcestershire")).toEqual(["fish"]);
  });
  it("Gin and other plain ingredients trigger nothing", () => {
    for (const n of ["Gin", "Lime juice", "Tequila", "Triple sec", "Sugar syrup", "Peach schnapps", "Creme de cacao", ""]) expect(allergensForName(n)).toEqual([]);
  });
  it("is case-insensitive and ignores extra whitespace", () => {
    expect(allergensForName("  EGG   WHITE ")).toEqual(["egg"]);
    expect(allergensForName("HEAVY CREAM")).toEqual(["dairy"]);
  });
  it("matches whole words only", () => {
    expect(allergensForName("Eggplant bitters")).toEqual([]);
    expect(allergensForName("Buttermilk")).toEqual([]);
    expect(allergensForName("Cream")).toEqual(["dairy"]);
  });
  it("eggnog is both egg and dairy", () => {
    expect(allergensForName("Eggnog")).toEqual(["dairy", "egg"]);
  });
  it("plant milks and cream of coconut are not flagged as dairy", () => {
    for (const n of ["Coconut milk", "Cream of coconut", "Almond milk", "Cream soda"]) expect(allergensForName(n)).not.toContain("dairy");
    expect(allergensForName("Almond milk")).toEqual(["nuts"]);
  });
  it("collects groups across a recipe in a fixed order, without duplicates", () => {
    expect(allergensFor(["Gin", "Egg white", "Amaretto", "Heavy cream", "Cream"])).toEqual(["dairy", "egg", "nuts"]);
    expect(allergensFor(["Gin", "Lime juice"])).toEqual([]);
    expect(allergensFor([])).toEqual([]);
  });
});
