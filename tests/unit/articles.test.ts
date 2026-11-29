import { describe, expect, it } from "vitest";
import { ARTICLES } from "../../src/content/articles";

describe("outbound articles (D5: links only)", () => {
  it("has at least one article with a title, publisher and https URL", () => {
    expect(ARTICLES.length).toBeGreaterThan(0);
    for (const a of ARTICLES) {
      expect(a.title.trim()).not.toBe("");
      expect(a.publisher.trim()).not.toBe("");
      const u = new URL(a.url);
      expect(u.protocol).toBe("https:");
      expect(u.username + u.password).toBe("");
    }
  });
  it("has no duplicate URLs or titles", () => {
    expect(new Set(ARTICLES.map((a) => a.url)).size).toBe(ARTICLES.length);
    expect(new Set(ARTICLES.map((a) => a.title)).size).toBe(ARTICLES.length);
  });
  it("carries only link fields (no article body to host or cache)", () => {
    for (const a of ARTICLES) expect(Object.keys(a).sort()).toEqual(["publisher", "title", "url"]);
  });
});
