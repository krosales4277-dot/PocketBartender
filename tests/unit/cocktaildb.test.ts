import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { createCocktailDbClient, isPremiumKey, pairIngredients } from "../../netlify/functions/_shared/cocktaildb";

const fx = (n: string) => readFileSync(new URL(`../fixtures/cocktaildb/${n}`, import.meta.url), "utf8");
const ok = (body: string) => new Response(body, { status: 200 });
const client = (body: string, apiKey?: string) =>
  createCocktailDbClient({ apiKey, fetchImpl: (async () => ok(body)) as typeof fetch, sleep: async () => {} });

describe("cocktaildb client (recorded fixtures)", () => {
  it("normalises the Margarita lookup: trimmed measures, paired ingredients, IBA, attribution", async () => {
    const r = await client(fx("lookup-11007.json")).lookup("11007");
    expect(r?.name).toBe("Margarita");
    expect(r?.iba).toBe(true);
    expect(r?.ingredients[0]).toEqual({ name: "Tequila", measure: "1 1/2 oz" });
    expect(r?.ingredients.every((i) => i.name === i.name.trim() && (i.measure === null || i.measure === i.measure.trim()))).toBe(true);
    expect(r?.url).toBe("https://www.thecocktaildb.com/drink/11007");
    expect(r?.attribution).toContain("TheCocktailDB");
  });
  it("tolerates the extra translated instruction keys on live records", () => {
    expect(fx("lookup-11007.json")).toContain("strInstructionsES");
  });
  it("parses search results", async () => {
    const list = await client(fx("search-margarita.json")).search("margarita");
    expect(list.length).toBeGreaterThan(1);
    expect(list.map((d) => d.id)).toContain("11007");
  });
  it("parses filter summaries", async () => {
    const list = await client(fx("filter-gin.json")).filterByIngredient("Gin");
    expect(list[0]).toMatchObject({ id: "15300", name: "3-Mile Long Island Iced Tea" });
    expect(list[0]?.thumb).toMatch(/^https:/);
  });
  it.each(["empty-search.json", "empty-lookup.json", "empty-filter.json"])("treats %s as not found", async (f) => {
    const c = client(fx(f));
    expect(await c.lookup("1")).toBeNull();
    expect(await c.search("x")).toEqual([]);
    expect(await c.filterByIngredient("x")).toEqual([]);
  });
  it("rejects an unexpected shape with bad_shape", async () => {
    await expect(client('{"error":"x"}').search("a")).rejects.toMatchObject({ code: "bad_shape" });
  });
});

describe("ingredient and measure pairing", () => {
  it("skips empty names, nulls blank measures, keeps order", () => {
    expect(
      pairIngredients({ strIngredient1: "Gin ", strMeasure1: "2 oz ", strIngredient2: "Lime", strMeasure2: null, strIngredient3: "", strMeasure3: "1", strIngredient4: null }),
    ).toEqual([{ name: "Gin", measure: "2 oz" }, { name: "Lime", measure: null }]);
  });
});

describe("premium detection and endpoints", () => {
  it("treats unset, empty and '1' as free", () => {
    expect([undefined, "", " ", "1"].map(isPremiumKey)).toEqual([false, false, false, false]);
    expect(isPremiumKey("abc123")).toBe(true);
  });
  it("blocks premium endpoints on the free key without calling upstream", async () => {
    const f = vi.fn();
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch });
    await expect(c.popular()).rejects.toMatchObject({ code: "premium_required" });
    await expect(c.filterByIngredients(["Gin", "Lime"])).rejects.toMatchObject({ code: "premium_required" });
    expect(f).not.toHaveBeenCalled();
  });
  it("parses the doc-derived popular.php shape with a Premium key", async () => {
    const list = await client(fx("popular-premium.DOC-DERIVED.json"), "premium-key").popular();
    expect(list.map((d) => d.id)).toEqual(["11007", "11118"]);
  });
  it("puts the key in the URL path only for upstream, never in errors", async () => {
    const f = vi.fn(async () => new Response("no", { status: 404 }));
    const c = createCocktailDbClient({ apiKey: "secret-key-xyz", fetchImpl: f as unknown as typeof fetch });
    const err = await c.lookup("1").catch((e: Error) => e);
    expect((err as Error).message).not.toContain("secret-key-xyz");
    expect(String(f.mock.calls[0]?.[0])).toContain("/v1/secret-key-xyz/lookup.php?i=1");
  });
});

describe("retries", () => {
  it("retries 5xx twice then succeeds, and sends a generic User-Agent", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(ok(fx("lookup-11007.json")));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    expect((await c.lookup("11007"))?.name).toBe("Margarita");
    expect(f).toHaveBeenCalledTimes(3);
    expect((f.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ "User-Agent": "PocketBartender/1.0" });
  });
  it("gives up after 2 retries on network errors", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    await expect(c.lookup("1")).rejects.toMatchObject({ code: "upstream_unavailable" });
    expect(f).toHaveBeenCalledTimes(3);
  });
  it("never retries a 4xx", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    await expect(c.lookup("1")).rejects.toMatchObject({ code: "upstream_unavailable" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});
