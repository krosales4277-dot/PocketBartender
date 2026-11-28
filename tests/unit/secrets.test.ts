import { describe, expect, it } from "vitest";
import { SECRET_PATTERNS, findSecrets } from "../../scripts/secret-patterns.mjs";

describe("dist secret grep", () => {
  it("covers the five required prefixes", () => {
    expect(SECRET_PATTERNS).toHaveLength(5);
  });
  it("flags each pattern and passes clean text", () => {
    for (const p of SECRET_PATTERNS) expect(findSecrets(`const k = "${p}EXAMPLE";`)).toEqual([p]);
    expect(findSecrets("const k = 'hello';")).toEqual([]);
  });
});
