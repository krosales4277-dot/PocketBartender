import { describe, expect, it } from "vitest";
import { clearAllData, createMemoryStore, createResilientStore } from "../../src/lib/db";
import { BarState, INGREDIENT_VOCABULARY, candidateNames, closestName, groupItems, parseBarBackup, exportBar, resolveInput, suggestions } from "../../src/lib/bar";
import { loadPrefs, savePrefs } from "../../src/lib/prefs";
import { IMPLIES, STAND_INS, SYNONYMS } from "../../src/lib/ingredients";

describe("storage", () => {
  it("stores, lists and deletes records by their key", async () => {
    const kv = createMemoryStore();
    await kv.put("bar", { name: "gin", addedAt: 1 });
    await kv.put("meta", { staples: false }, "prefs");
    expect(await kv.getAll("bar")).toEqual([{ name: "gin", addedAt: 1 }]);
    expect(await kv.get("meta", "prefs")).toEqual({ staples: false });
    await kv.delete("bar", "gin");
    expect(await kv.getAll("bar")).toEqual([]);
  });
  it("falls back to memory when IndexedDB is missing and says so", async () => {
    let failed = 0;
    const kv = createResilientStore(undefined, () => { failed++; });
    await kv.put("bar", { name: "vodka", addedAt: 2 });
    expect(await kv.getAll("bar")).toHaveLength(1);
    expect(failed).toBeGreaterThan(0);
  });
  it("clears everything", async () => {
    const kv = createMemoryStore();
    await kv.put("bar", { name: "gin", addedAt: 1 });
    await kv.put("favourites", { id: "1", savedAt: 1, recipe: null });
    await clearAllData(kv);
    expect(await kv.getAll("bar")).toEqual([]);
    expect(await kv.getAll("favourites")).toEqual([]);
  });
  it("keeps preferences with defaults", async () => {
    const kv = createMemoryStore();
    expect(await loadPrefs(kv)).toEqual({ staples: true, mocktailsDefault: false });
    await savePrefs({ staples: false, mocktailsDefault: true }, kv);
    expect(await loadPrefs(kv)).toEqual({ staples: false, mocktailsDefault: true });
  });
});

describe("My bar", () => {
  it("maps a brand to its canonical name and shows the mapping", () => {
    expect(resolveInput("Tanqueray")).toEqual({ kind: "ok", name: "gin", mappedFrom: "Tanqueray" });
    expect(resolveInput("  Lime   juice ")).toEqual({ kind: "ok", name: "lime juice", mappedFrom: null });
    expect(resolveInput("   ")).toEqual({ kind: "empty" });
  });
  it("suggests a close name for a typo and nothing for nonsense", () => {
    expect(closestName("trple sec")).toBe("triple sec");
    expect(closestName("zzzzzz")).toBeNull();
    expect(suggestions("lim")[0]).toBe("lime juice");
  });
  it("adds once, rejects duplicates, removes and clears", async () => {
    const kv = createMemoryStore();
    const state = new BarState(() => kv);
    expect(await state.add("gin", 1)).toBe(true);
    expect(await state.add("Gin", 2)).toBe(false);
    expect(state.names()).toEqual(["gin"]);
    expect(await kv.getAll("bar")).toHaveLength(1);
    await state.remove("gin");
    expect(state.names()).toEqual([]);
    await state.add("vodka");
    await state.clear();
    expect(await kv.getAll("bar")).toEqual([]);
  });
  it("groups items and picks candidate names without staples, spirits first, capped", () => {
    const items = ["ice", "lime juice", "gin", "mystery", "triple sec"].map((name, i) => ({ name, addedAt: i }));
    expect(groupItems(items).map((g) => g.label)).toEqual(["Spirits", "Liqueurs and wine", "Mixers", "Other"]);
    expect(candidateNames(items, 3)).toEqual(["gin", "triple sec", "lime juice"]);
  });
  it("round-trips a backup and rejects other files", () => {
    const text = JSON.stringify(exportBar([{ name: "gin", addedAt: 1 }]));
    expect(parseBarBackup(text)).toEqual(["gin"]);
    expect(parseBarBackup("{}")).toBeNull();
    expect(parseBarBackup("not json")).toBeNull();
  });
});

describe("ingredient vocabulary", () => {
  // Every canonical name the matcher knows (synonym targets, implied names, stand-ins) must be offered as a suggestion,
  // or a person could never reach it by typing. Reads the tables themselves, so a new canonical name fails here until it is added.
  const canonicalNames = (): string[] => [
    ...Object.values(SYNONYMS),
    ...Object.keys(IMPLIES), ...Object.values(IMPLIES).flat(),
    ...Object.keys(STAND_INS), ...Object.values(STAND_INS).flat(),
  ];
  it("contains every canonical name in the matcher's tables", () => {
    expect(canonicalNames().length).toBeGreaterThan(10);
    // Names that only ever appear as recipe lines (peels) are not something a person has in their bar.
    const barable = canonicalNames().filter((n) => !/ peel$/.test(n));
    expect(barable.filter((n) => !INGREDIENT_VOCABULARY.includes(n))).toEqual([]);
  });
  it("offers club soda and both whisky spellings", () => {
    for (const n of ["club soda", "whisky", "scotch whisky"]) expect(INGREDIENT_VOCABULARY).toContain(n);
  });
});
