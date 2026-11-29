import { describe, expect, it } from "vitest";
import { MAX_EDGE, PRESELECT_CONFIDENCE, base64FromDataUrl, fitWithin, splitByConfidence } from "../../src/lib/photo";

describe("photo resize maths", () => {
  it("never upscales a small photo", () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
  it("limits the long edge to 1568 px and keeps the aspect ratio", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: MAX_EDGE, height: 1176 });
    expect(fitWithin(3024, 4032)).toEqual({ width: 1176, height: MAX_EDGE });
  });
  it("leaves exactly 1568 alone and never returns zero", () => {
    expect(fitWithin(1568, 1000)).toEqual({ width: 1568, height: 1000 });
    expect(fitWithin(100000, 1).height).toBe(1);
  });
  it("strips the data-URL prefix", () => {
    expect(base64FromDataUrl("data:image/jpeg;base64,QUJD")).toBe("QUJD");
    expect(base64FromDataUrl("nonsense")).toBe("");
  });
});

describe("photo results: what starts selected", () => {
  it("preselects items at 0.5 or above and leaves the rest unselected", () => {
    expect(PRESELECT_CONFIDENCE).toBe(0.5);
    const out = splitByConfidence([{ name: "Gin", confidence: 0.9 }, { name: "lime juice", confidence: 0.5 }, { name: "Vodka", confidence: 0.49 }, { name: "gin", confidence: 0.4 }]);
    expect(out).toEqual({ selected: ["gin", "lime juice"], maybe: ["vodka"] });
  });
});
