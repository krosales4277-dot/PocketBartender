import { describe, expect, it } from "vitest";
import { TABS, isAppLink, matchRoute, normalisePath } from "../../src/lib/routes";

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
  it("has a Home, Snap, My bar and Settings tab with labels", () => {
    expect(TABS.map((t) => t.tabLabel)).toEqual(["Home", "Snap", "My bar", "Settings"]);
  });
});
