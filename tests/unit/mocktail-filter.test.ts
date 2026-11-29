import { describe, expect, it } from "vitest";
import { isMocktail } from "../../src/views/ranking";
import type { Recipe } from "../../src/shared/contracts/drinks";

const recipe = (alcoholic: string | null): Recipe => ({ alcoholic } as unknown as Recipe);

describe("Mocktails only filter (isMocktail)", () => {
  it("keeps only strictly non-alcoholic recipes", () => {
    expect(isMocktail(recipe("Non alcoholic"))).toBe(true);
    expect(isMocktail(recipe("Non-alcoholic"))).toBe(true);
  });
  it("excludes optional-alcohol, alcoholic and unknown recipes", () => {
    expect(isMocktail(recipe("Optional alcohol"))).toBe(false);
    expect(isMocktail(recipe("Alcoholic"))).toBe(false);
    expect(isMocktail(recipe(null))).toBe(false);
    expect(isMocktail(recipe(""))).toBe(false);
  });
});
