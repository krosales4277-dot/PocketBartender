import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { CocktailDbError, createCocktailDbClient, isPremiumKey, pairIngredients, toApiErrorCode, toRecipe } from "../../netlify/functions/_shared/cocktaildb";
import { ERROR_STATUS } from "../../src/shared/contracts/errors";
import { Recipe, toDrinkRecord } from "../../src/shared/contracts/drinks";
import { isIBA } from "../../src/lib/match";
import { reasons } from "../../src/lib/reasons";

const fx = (n: string) => readFileSync(new URL(`../fixtures/cocktaildb/${n}`, import.meta.url), "utf8");
const ok = (body: string) => new Response(body, { status: 200 });
const RawFor = (o: Record<string, unknown>) => o as Parameters<typeof toRecipe>[0];
// eslint-disable-next-line @typescript-eslint/no-unused-vars -- parameter types the mock calls
const fakeFetch = (f: (u: RequestInfo | URL) => Response | Promise<Response>) => vi.fn(async (u: RequestInfo | URL, _init?: RequestInit) => f(u));
const client = (body: string, apiKey?: string) =>
  createCocktailDbClient({ apiKey, fetchImpl: (async () => ok(body)) as typeof fetch, sleep: async () => {} });

describe("cocktaildb client (recorded fixtures)", () => {
  it("normalises the Margarita lookup: trimmed measures, paired ingredients, IBA string, contract fields", async () => {
    const r = await client(fx("lookup-11007.json")).lookup("11007");
    expect(r?.name).toBe("Margarita");
    expect(r?.ingredients[0]).toEqual({ name: "Tequila", measure: "1 1/2 oz" });
    expect(r?.ingredients.every((i) => i.name === i.name.trim() && (i.measure === null || i.measure === i.measure.trim()))).toBe(true);
    expect(r?.source).toBe("https://www.thecocktaildb.com/drink/11007");
    expect(r?.iba).toBe("Contemporary Classics");
    expect(r?.image).toMatch(/^https:\/\/www\.thecocktaildb\.com\/images\//);
    expect(r).not.toHaveProperty("attribution");
  });
  it("toRecipe ignores the extra translated instruction keys on live records", () => {
    const raw = (JSON.parse(fx("lookup-11007.json")) as { drinks: Record<string, unknown>[] }).drinks[0] as Record<string, unknown>;
    expect(Object.keys(raw).some((k) => k.startsWith("strInstructionsES"))).toBe(true);
    const r = toRecipe(RawFor(raw));
    expect(Object.keys(r).sort()).toEqual(["alcoholic", "category", "glass", "iba", "id", "image", "ingredients", "instructions", "name", "source", "tags"]);
    expect(r.instructions).toMatch(/^Rub the rim/); // English text, never a translated field
    expect(Recipe.safeParse(r).success).toBe(true);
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
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- parameter types the mock calls
    const f = vi.fn(async (_u: RequestInfo | URL) => new Response("no", { status: 404 }));
    const c = createCocktailDbClient({ apiKey: "secret-key-xyz", fetchImpl: f as unknown as typeof fetch });
    const err = await c.lookup("1").catch((e: Error) => e);
    expect((err as Error).message).not.toContain("secret-key-xyz");
    expect(String(f.mock.calls[0]?.[0])).toContain("/v1/secret-key-xyz/lookup.php?i=1");
  });
});

describe("retries", () => {
  it("retries one 5xx by default then succeeds, and sends a generic User-Agent", async () => {
    const f = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockResolvedValueOnce(ok(fx("lookup-11007.json")));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    expect((await c.lookup("11007"))?.name).toBe("Margarita");
    expect(f).toHaveBeenCalledTimes(2);
    expect((f.mock.calls[0]?.[1] as RequestInit).headers).toMatchObject({ "User-Agent": "PocketBartender/1.0" });
  });
  it("gives up after the one default retry on network errors", async () => {
    const f = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    await expect(c.lookup("1")).rejects.toMatchObject({ code: "unavailable" });
    expect(f).toHaveBeenCalledTimes(2);
  });
  it("never retries a 4xx", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    await expect(c.lookup("1")).rejects.toMatchObject({ code: "unavailable" });
    expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("contract mapping and the IBA path (Pip F2)", () => {
  it("Daiquiri: strIBA null + tag IBA survives toRecipe, Recipe.parse, toDrinkRecord, isIBA and reasons", async () => {
    const raw = (JSON.parse(fx("lookup-11006.json")) as { drinks: Record<string, unknown>[] }).drinks[0] as Record<string, unknown>;
    expect(raw["strIBA"]).toBeNull();
    expect(raw["strTags"]).toContain("IBA");
    const recipe = Recipe.parse(await client(fx("lookup-11006.json")).lookup("11006"));
    expect(recipe.iba).toBeNull();
    expect(recipe.tags).toContain("IBA");
    const rec = toDrinkRecord(recipe);
    expect(isIBA(rec)).toBe(true);
    const why = reasons(rec, ["Light rum", "Lime juice", "Sugar syrup"]).map((r) => r.key);
    expect(why).toContain("iba");
    expect(reasons(rec, ["Light rum"], { source: "classics" }).map((r) => r.key)).not.toContain("iba");
  });
  it("Non alcoholic and Optional alcohol records keep strAlcoholic verbatim", async () => {
    const na = await client(fx("lookup-12560-non-alcoholic.json")).lookup("12560");
    const oa = await client(fx("lookup-12864-optional-alcohol.json")).lookup("12864");
    expect(na?.alcoholic).toBe("Non alcoholic");
    expect(oa?.alcoholic).toBe("Optional alcohol");
    expect(Recipe.safeParse(na).success && Recipe.safeParse(oa).success).toBe(true);
  });
  it("search.php?f=a: every live row passes the validators and the contract", async () => {
    const list = await client(fx("search-f-a.json")).searchByLetter("a");
    expect(list.length).toBeGreaterThan(10);
    for (const r of list) expect(Recipe.safeParse(r).success, r.id).toBe(true);
  });
  it("uses the free key lookup URL shape and sends no attribution field", async () => {
    const f = fakeFetch(() => ok(fx("lookup-11006.json")));
    await createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch }).lookup("11006");
    expect(String(f.mock.calls[0]?.[0])).toBe("https://www.thecocktaildb.com/api/json/v1/1/lookup.php?i=11006");
  });
  it("handles all 15 ingredient slots", async () => {
    const d: Record<string, string> = { idDrink: "1", strDrink: "Full" };
    for (let i = 1; i <= 15; i++) { d[`strIngredient${i}`] = `Ing ${i}`; d[`strMeasure${i}`] = `${i} oz `; }
    const r = await client(JSON.stringify({ drinks: [d] })).lookup("1");
    expect(r?.ingredients).toHaveLength(15);
    expect(r?.ingredients[14]).toEqual({ name: "Ing 15", measure: "15 oz" });
    expect(Recipe.safeParse(r).success).toBe(true);
  });
});

describe("validation of upstream data (Vera F2/F3)", () => {
  const row = (extra: Record<string, unknown>) => JSON.stringify({ drinks: [{ idDrink: "1", strDrink: "X", ...extra }] });
  it("non-JSON 200 is bad_shape", async () => {
    await expect(client("<html>nope</html>").lookup("1")).rejects.toMatchObject({ code: "bad_shape" });
  });
  it("body over 1 MB is bad_shape", async () => {
    await expect(client(row({ strInstructions: "a".repeat(1_100_000) })).lookup("1")).rejects.toMatchObject({ code: "bad_shape" });
    const big = new Response("{}", { status: 200, headers: { "content-length": "2000000" } });
    const c = createCocktailDbClient({ fetchImpl: (async () => big) as typeof fetch });
    await expect(c.lookup("1")).rejects.toMatchObject({ code: "bad_shape" });
  });
  it.each([
    ["non-digit id", { idDrink: "abc" }],
    ["id too long", { idDrink: "12345678901" }],
    ["name over 200", { strDrink: "n".repeat(201) }],
    ["instructions over 5000", { strInstructions: "i".repeat(5001) }],
    ["ingredient over 100", { strIngredient1: "g".repeat(101) }],
    ["measure over 100", { strMeasure1: "m".repeat(101) }],
    ["a 16th ingredient slot", { strIngredient16: "Extra" }],
  ])("rejects an oversized or malformed row: %s", async (_n, extra) => {
    await expect(client(row(extra as Record<string, unknown>)).lookup("1")).rejects.toMatchObject({ code: "bad_shape" });
  });
  it("accepts values at the limits", async () => {
    const r = await client(row({ strDrink: "n".repeat(200), strInstructions: "i".repeat(5000), strIngredient1: "g".repeat(100), strMeasure1: "m".repeat(100) })).lookup("1");
    expect(r?.instructions).toHaveLength(5000);
  });
  it.each(["javascript:alert(1)", "http://www.thecocktaildb.com/images/x.jpg", "https://evil.example/images/x.jpg", "https://www.thecocktaildb.com.evil.example/images/x.jpg", "https://www.thecocktaildb.com/other/x.jpg", "  "])(
    "thumb %j becomes null",
    async (thumb) => {
      const r = await client(row({ strDrinkThumb: thumb })).lookup("1");
      expect(r?.image).toBeNull();
      const [s] = await client(JSON.stringify({ drinks: [{ idDrink: "1", strDrink: "X", strDrinkThumb: thumb }] })).filterByIngredient("Gin");
      expect(s?.thumb).toBeNull();
    },
  );
  it("keeps a genuine TheCocktailDB image", async () => {
    const r = await client(row({ strDrinkThumb: "https://www.thecocktaildb.com/images/media/drink/a.jpg" })).lookup("1");
    expect(r?.image).toBe("https://www.thecocktaildb.com/images/media/drink/a.jpg");
  });
  it("validates lookup ids and ingredient text before any request", async () => {
    const f = vi.fn();
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch });
    for (const id of ["", "abc", "1/../2", "1?x=1", "12345678901", "1 "]) await expect(c.lookup(id)).rejects.toMatchObject({ code: "bad_input" });
    for (const n of ["", "gin&i=rum#", "a/b", "x".repeat(65), "<script>", "gin\nrum"]) {
      if (n === "gin&i=rum#") continue; // '&' is allowed by the shared charset; URLSearchParams encodes it
      await expect(c.filterByIngredient(n)).rejects.toMatchObject({ code: "bad_input" });
      await expect(c.search(n)).rejects.toMatchObject({ code: "bad_input" });
    }
    expect(f).not.toHaveBeenCalled();
  });
  it("encodes '&' in an ingredient so it cannot add a parameter", async () => {
    const f = fakeFetch(() => ok(fx("empty-filter.json")));
    await createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch }).filterByIngredient("Gin & Tonic");
    expect(String(f.mock.calls[0]?.[0])).toContain("i=Gin+%26+Tonic");
  });
});

describe("errors map to contract codes and never leak the key", () => {
  it("toApiErrorCode returns only codes in ERROR_STATUS", () => {
    const m = { bad_shape: "upstream_unavailable", timeout: "upstream_timeout", unavailable: "upstream_unavailable", premium_required: "upstream_unavailable", bad_input: "bad_request" } as const;
    for (const [k, v] of Object.entries(m)) {
      expect(toApiErrorCode(k as keyof typeof m)).toBe(v);
      expect(v in ERROR_STATUS).toBe(true);
    }
  });
  it("the key TESTKEY123456 never appears in an error on 500, 4xx, timeout, bad shape", async () => {
    const key = "TESTKEY123456";
    const cases: Array<() => Response | Promise<Response>> = [
      () => new Response("", { status: 500 }),
      () => new Response("", { status: 403 }),
      () => { throw new DOMException(`timed out ${key}`, "TimeoutError"); },
      () => ok("{}"),
    ];
    for (const make of cases) {
      const clock = { t: 0 };
      const c = createCocktailDbClient({ apiKey: key, fetchImpl: (async () => make()) as typeof fetch, sleep: async () => {}, now: () => clock.t });
      const err = (await c.lookup("1").catch((e: unknown) => e)) as CocktailDbError;
      expect(err).toBeInstanceOf(CocktailDbError);
      expect(`${err.message} ${err.name} ${String(err.stack).split("\n")[0]}`).not.toContain(key);
      expect(JSON.stringify(err)).not.toContain(key);
    }
  });
  it("a timed-out call ends as code 'timeout' (-> upstream_timeout)", async () => {
    const f = vi.fn().mockRejectedValue(new DOMException("t", "TimeoutError"));
    const c = createCocktailDbClient({ fetchImpl: f as unknown as typeof fetch, sleep: async () => {} });
    const err = (await c.lookup("1").catch((e: unknown) => e)) as CocktailDbError;
    expect(err.code).toBe("timeout");
    expect(toApiErrorCode(err.code)).toBe("upstream_timeout");
  });
});

describe("deadlines with a fake clock (Vera F1)", () => {
  const harness = (attemptCostMs: number, respond: () => Response | "throw-timeout") => {
    const clock = { t: 0 };
    const sleeps: number[] = [];
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- parameter types the mock calls
    const f = vi.fn(async (_u: RequestInfo | URL, _init?: RequestInit) => {
      clock.t += attemptCostMs;
      const r = respond();
      if (r === "throw-timeout") throw new DOMException("t", "TimeoutError");
      return r;
    });
    return { clock, sleeps, f, opts: { fetchImpl: f as unknown as typeof fetch, now: () => clock.t, sleep: async (ms: number) => { sleeps.push(ms); clock.t += ms; } } };
  };
  it("always-503 gives up within 10 s with at most one retry", async () => {
    const h = harness(4000, () => new Response("", { status: 503 }));
    await expect(createCocktailDbClient(h.opts).lookup("1")).rejects.toMatchObject({ code: "unavailable" });
    expect(h.f).toHaveBeenCalledTimes(2);
    expect(h.clock.t).toBeLessThanOrEqual(10_000);
  });
  it("always-timeout gives up within 10 s as 'timeout'", async () => {
    const h = harness(4000, () => "throw-timeout");
    await expect(createCocktailDbClient(h.opts).lookup("1")).rejects.toMatchObject({ code: "timeout" });
    expect(h.clock.t).toBeLessThanOrEqual(10_000);
  });
  it("does not retry when fewer than 3 s remain", async () => {
    const h = harness(8000, () => new Response("", { status: 503 })); // 2 s left after the first attempt
    await expect(createCocktailDbClient(h.opts).lookup("1")).rejects.toMatchObject({ code: "unavailable" });
    expect(h.f).toHaveBeenCalledTimes(1);
    expect(h.sleeps).toEqual([]);
  });
  it("honours Retry-After on 429, then succeeds", async () => {
    let n = 0;
    const h = harness(100, () => (n++ === 0 ? new Response("", { status: 429, headers: { "retry-after": "2" } }) : ok(fx("lookup-11006.json"))));
    expect((await createCocktailDbClient(h.opts).lookup("11006"))?.name).toBe("Daiquiri");
    expect(h.sleeps).toEqual([2000]);
  });
  it("caps a huge Retry-After at 3 s", async () => {
    let n = 0;
    const h = harness(100, () => (n++ === 0 ? new Response("", { status: 429, headers: { "retry-after": "120" } }) : ok(fx("lookup-11006.json"))));
    await createCocktailDbClient(h.opts).lookup("11006");
    expect(h.sleeps).toEqual([3000]);
  });
  it("retries are configurable (0 = single attempt, 2 = up to three)", async () => {
    const a = harness(10, () => new Response("", { status: 500 }));
    await expect(createCocktailDbClient({ ...a.opts, retries: 0 }).lookup("1")).rejects.toBeInstanceOf(CocktailDbError);
    expect(a.f).toHaveBeenCalledTimes(1);
    const b = harness(10, () => new Response("", { status: 500 }));
    await expect(createCocktailDbClient({ ...b.opts, retries: 2 }).lookup("1")).rejects.toBeInstanceOf(CocktailDbError);
    expect(b.f).toHaveBeenCalledTimes(3);
  });
});

describe("classic-pick fixtures (recorded 2026-11-29)", () => {
  it.each(["17197", "11410", "17200", "11462", "13971"])("lookup-%s passes the contract through toRecipe", async (id) => {
    const r = await client(fx(`lookup-${id}.json`)).lookup(id);
    expect(r?.id).toBe(id);
    expect(Recipe.safeParse(r).success).toBe(true);
  });
  it("the free key's filter.php returns a single row (why drinks also searches by name)", async () => {
    expect(await client(fx("filter-lime.json")).filterByIngredient("lime")).toHaveLength(1);
  });
});
