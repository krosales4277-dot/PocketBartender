import { APP_ROUTES } from "../../src/shared/contracts/routes";
import { describe, expect, it } from "vitest";
import { TABS, drinkIdFrom, isAppLink, matchRoute, normalisePath, tabsHidden } from "../../src/lib/routes";

describe("routes", () => {
  it("matches every tab by its path", () => {
    for (const t of TABS) expect(matchRoute(t.path).id).toBe(t.id);
  });
  it("tolerates trailing slashes, repeated slashes, case and /index.html", () => {
    expect(matchRoute("/snap/").id).toBe("snap");
    expect(matchRoute("//Settings").id).toBe("settings");
    expect(matchRoute("/index.html").id).toBe("home");
    expect(normalisePath("bar")).toBe("/bar");
  });
  it("returns not-found for unknown paths, including /api", () => {
    expect(matchRoute("/nope").id).toBe("not-found");
    expect(matchRoute("/api/vision").id).toBe("not-found");
  });
  it("only treats same-origin known routes as in-app links", () => {
    const origin = "https://example.test";
    expect(isAppLink(new URL("/bar", origin), origin)).toBe(true);
    expect(isAppLink(new URL("https://other.test/bar"), origin)).toBe(false);
    expect(isAppLink(new URL("/manifest.webmanifest", origin), origin)).toBe(false);
  });
  it("has five tabs in order: Home, Snap, My bar, Favourites, Settings", () => {
    expect(TABS.map((t) => t.tabLabel)).toEqual(["Home", "Snap", "My bar", "Favourites", "Settings"]);
  });
  it("hides the tab bar on console chat and proposal pages and /auth/*, not on the /console list", () => {
    expect(tabsHidden(matchRoute("/console/agents/x"))).toBe(true);
    expect(tabsHidden(matchRoute("/console/proposals/p-1"))).toBe(true);
    expect(tabsHidden(matchRoute("/auth/callback"))).toBe(true);
    for (const p of ["/console", "/", "/snap", "/bar", "/favourites", "/settings", "/drink/1", "/results"]) expect(tabsHidden(matchRoute(p)), p).toBe(false);
    expect(matchRoute("/console").title).toBe("Agents");
    expect(matchRoute("/agents").id).toBe("not-found");
  });
  it("reads the drink id from /drink/:id", () => {
    expect(drinkIdFrom("/drink/11007")).toBe("11007");
    expect(drinkIdFrom("/bar")).toBeNull();
  });
  it("matches every APP_ROUTES example from the shared contract", () => {
    for (const r of APP_ROUTES) expect(matchRoute(r.example).id, r.example).not.toBe("not-found");
  });
  it("sends /auth/* to the bare auth landing pages (no tab bar) and nothing else", () => {
    for (const p of ["/auth/callback", "/auth/confirm", "/auth/reset"]) {
      expect(matchRoute(p).id).toBe("auth");
      expect(matchRoute(p).bare).toBe(true);
    }
    expect(matchRoute("/auth/other").id).toBe("not-found");
    expect(matchRoute("/auth").id).toBe("not-found");
    expect(matchRoute("/settings").bare).toBeUndefined();
  });
  it("matches dynamic routes only with exactly one id segment", () => {
    expect(matchRoute("/drink/11007").id).toBe("drink");
    expect(matchRoute("/drink/").id).toBe("not-found");
    expect(matchRoute("/drink/1/2").id).toBe("not-found");
    expect(matchRoute("/console/agents/software-architect").id).toBe("console");
    expect(matchRoute("/console/nope/x").id).toBe("not-found");
  });
});
