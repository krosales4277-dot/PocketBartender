import { describe, expect, it } from "vitest";
import { cacheableDrinksResponse, strategyFor } from "../../sw/routing";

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
