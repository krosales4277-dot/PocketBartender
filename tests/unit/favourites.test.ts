import { describe, expect, it } from "vitest";
import { DAY_MS, FavouritesState, byFilter, exportFavourites, inWindow, parseFavouritesBackup, type Favourite } from "../../src/lib/favourites";
import { createMemoryStore } from "../../src/lib/db";
import type { Recipe } from "../../src/shared/contracts/drinks";

const recipe = (id: string, alcoholic: string | null): Recipe => ({
  id, name: `Drink ${id}`, category: null, alcoholic, iba: null, glass: null, instructions: "Stir.", image: null, ingredients: [], tags: [],
  source: `https://www.thecocktaildb.com/drink/${id}`,
});
const NOW = Date.UTC(2026, 10, 29);
const fav = (id: string, days: number, alc = "Alcoholic"): Favourite => ({ id, savedAt: NOW - days * DAY_MS, recipe: recipe(id, alc) });

describe("favourites", () => {
  it("This week keeps 7 days, This month keeps 30, newest first", () => {
    const list = [fav("1", 2), fav("2", 12), fav("3", 40)];
    expect(inWindow(list, 7, NOW).map((f) => f.id)).toEqual(["1"]);
    expect(inWindow(list, 30, NOW).map((f) => f.id)).toEqual(["1", "2"]);
  });
  it("filters by alcohol kind", () => {
    const unknown: Favourite = { id: "4", savedAt: NOW - DAY_MS, recipe: recipe("4", null) };
    const unresolved: Favourite = { id: "5", savedAt: NOW - DAY_MS, recipe: null };
    const list = [fav("1", 1), fav("2", 1, "Non alcoholic"), fav("3", 1, "Optional alcohol"), unknown, unresolved];
    // Alcoholic = everything not strictly non-alcoholic (Alcohol optional and unknown included); Non-alcoholic is strict.
    expect(byFilter(list, "alcoholic").map((f) => f.id)).toEqual(["1", "3", "4"]);
    expect(byFilter(list, "non-alcoholic").map((f) => f.id)).toEqual(["2"]);
    expect(byFilter(list, "all")).toHaveLength(5);
  });
  it("exports only ids and timestamps and imports them back", () => {
    const out = exportFavourites([fav("7", 1)]);
    expect(JSON.stringify(out)).not.toContain("Drink 7");
    expect(parseFavouritesBackup(JSON.stringify(out))).toEqual([{ id: "7", savedAt: NOW - DAY_MS }]);
  });
  it("rejects a bad backup without a partial result", () => {
    expect(parseFavouritesBackup("{}")).toBeNull();
    expect(parseFavouritesBackup(JSON.stringify({ app: "pocket-bartender", kind: "favourites", version: 1, favourites: [{ id: "x", savedAt: "2026-01-01T00:00:00Z" }] }))).toBeNull();
  });
  it("toggles, persists and keeps the original time on undo", async () => {
    const kv = createMemoryStore();
    const s = new FavouritesState(() => kv);
    expect(await s.toggle(recipe("5", "Alcoholic"))).toBe(true);
    expect(s.has("5")).toBe(true);
    const prev = await s.remove("5");
    expect(s.has("5")).toBe(false);
    if (prev) await s.put(prev);
    expect(s.list()[0]?.savedAt).toBe(prev?.savedAt);
    expect(await kv.getAll("favourites")).toHaveLength(1);
  });
});
