import { describe, expect, it } from "vitest";
import { cacheableDrinksResponse, strategyFor } from "../../sw/routing";
import { imageCacheFirst } from "../../sw/images";

const origin = "https://pb.example";
const pre = new Set(["/", "/assets/index-abc.js", "/manifest.webmanifest"]);
const s = (path: string, method = "GET", mode = "no-cors", base = origin) => strategyFor(new URL(path, base), method, mode, origin, pre);

describe("service worker routing", () => {
  it("never intercepts /api/* other than GET /api/drinks/* (any method, any mode)", () => {
    expect(s("/api/vision", "POST")).toBe("passthrough");
    expect(s("/api/vision")).toBe("passthrough");
    expect(s("/api/console/chat", "GET")).toBe("passthrough");
    expect(s("/api/console/agents", "GET", "navigate")).toBe("passthrough");
    expect(s("/api")).toBe("passthrough");
  });
  it("never intercepts cross-origin requests or non-GET", () => {
    expect(s("/rest/v1/profiles", "GET", "cors", "https://abc.supabase.co")).toBe("passthrough");
    expect(s("/", "POST", "navigate")).toBe("passthrough");
  });
  it("serves GET /api/drinks/* network-first and never other methods", () => {
    expect(s("/api/drinks/lookup?id=1")).toBe("drinks-api");
    expect(s("/api/drinks/picks")).toBe("drinks-api");
    expect(s("/api/drinks/candidates?i=gin", "GET", "cors")).toBe("drinks-api");
    expect(s("/api/drinks/lookup?id=1", "POST")).toBe("passthrough");
    expect(s("/api/drinksx")).toBe("passthrough");
  });
  it("caches only TheCocktailDB pictures from other origins, cache-first", () => {
    expect(s("/images/media/drink/x.jpg/small", "GET", "no-cors", "https://www.thecocktaildb.com")).toBe("image");
    expect(s("/api/json/v1/1/random.php", "GET", "cors", "https://www.thecocktaildb.com")).toBe("passthrough");
    expect(s("/images/a.jpg", "GET", "no-cors", "https://evil.example")).toBe("passthrough");
    expect(s("/images/a.jpg", "POST", "no-cors", "https://www.thecocktaildb.com")).toBe("passthrough");
    expect(s("/images/a.jpg", "GET", "no-cors", "http://www.thecocktaildb.com")).toBe("passthrough");
  });
  it("only keeps 200 answers for offline recipes", () => {
    expect(cacheableDrinksResponse(200)).toBe(true);
    for (const st of [404, 429, 500, 503]) expect(cacheableDrinksResponse(st)).toBe(false);
  });
  it("leaves /sw.js and /auth/* to the network", () => {
    expect(s("/sw.js")).toBe("passthrough");
    expect(s("/auth/callback", "GET", "navigate")).toBe("passthrough");
  });
  it("serves navigations with the shell fallback and precached files cache-first", () => {
    expect(s("/snap", "GET", "navigate")).toBe("navigation");
    expect(s("/assets/index-abc.js")).toBe("precache");
    expect(s("/not-precached.png")).toBe("passthrough");
  });
  it("does not treat /apiary as /api", () => {
    expect(s("/apiary", "GET", "navigate")).toBe("navigation");
  });
});

describe("service worker picture cache", () => {
  const request = new Request("https://www.thecocktaildb.com/images/media/drink/a.jpg/small");
  const fakeCaches = (cache: Partial<Cache>): Pick<CacheStorage, "open"> => ({ open: () => Promise.resolve(cache as Cache) });
  const good = () => new Response("img", { status: 200 });

  it("still returns the picture when cache.put rejects", async () => {
    const cache = { match: () => Promise.resolve(undefined), put: () => Promise.reject(new Error("QuotaExceededError")), keys: () => Promise.resolve([]), delete: () => Promise.resolve(true) };
    const res = await imageCacheFirst(request, fakeCaches(cache), () => Promise.resolve(good()));
    expect(await res.text()).toBe("img");
  });
  it("still returns the picture when trimming or opening the cache fails", async () => {
    const trimFails = { match: () => Promise.resolve(undefined), put: () => Promise.resolve(), keys: () => Promise.reject(new Error("boom")), delete: () => Promise.resolve(true) };
    expect(await (await imageCacheFirst(request, fakeCaches(trimFails), () => Promise.resolve(good()))).text()).toBe("img");
    const noCache: Pick<CacheStorage, "open"> = { open: () => Promise.reject(new Error("no storage")) };
    expect(await (await imageCacheFirst(request, noCache, () => Promise.resolve(good()))).text()).toBe("img");
  });
  it("keeps only readable ok answers (no opaque, no errors) and serves a hit without the network", async () => {
    const stored: Request[] = [];
    const cache = { match: () => Promise.resolve(undefined), put: (r: Request) => { stored.push(r); return Promise.resolve(); }, keys: () => Promise.resolve([]), delete: () => Promise.resolve(true) };
    await imageCacheFirst(request, fakeCaches(cache), () => Promise.resolve(new Response("x", { status: 404 })));
    await imageCacheFirst(request, fakeCaches(cache), () => Promise.resolve(Object.defineProperties(new Response(null), { type: { value: "opaque" }, ok: { value: false }, status: { value: 0 } })));
    expect(stored).toHaveLength(0);
    await imageCacheFirst(request, fakeCaches(cache), () => Promise.resolve(good()));
    expect(stored).toHaveLength(1);
    const hit = { ...cache, match: () => Promise.resolve(new Response("cached")) };
    const never = () => Promise.reject(new Error("network used"));
    expect(await (await imageCacheFirst(request, fakeCaches(hit), never)).text()).toBe("cached");
  });
  it("drops the oldest pictures beyond the cap", async () => {
    const removed: string[] = [];
    const keys = ["a", "b", "c", "d"].map((k) => new Request(`https://www.thecocktaildb.com/images/${k}`));
    const cache = { match: () => Promise.resolve(undefined), put: () => Promise.resolve(), keys: () => Promise.resolve(keys), delete: (r: Request) => { removed.push(new URL(r.url).pathname); return Promise.resolve(true); } };
    await imageCacheFirst(request, fakeCaches(cache), () => Promise.resolve(good()), 2);
    expect(removed).toEqual(["/images/a", "/images/b"]);
  });
});
