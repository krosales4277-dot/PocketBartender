import { describe, expect, it } from "vitest";
import { IBA_CLASSIC_NAMES, classicPicksFor } from "../../src/data/classic-picks";

describe("classic picks", () => {
  it("has unique names", () => {
    expect(new Set(IBA_CLASSIC_NAMES).size).toBe(IBA_CLASSIC_NAMES.length);
  });
  it("is deterministic for the same UTC date, whatever the time of day", () => {
    const a = classicPicksFor(new Date("2026-11-28T00:00:01Z"));
    const b = classicPicksFor(new Date("2026-11-28T23:59:59Z"));
    expect(a).toEqual(b);
    expect(a).toHaveLength(5);
  });
  it("changes the next day and wraps around the list", () => {
    expect(classicPicksFor(new Date("2026-11-29T12:00:00Z"))).not.toEqual(classicPicksFor(new Date("2026-11-28T12:00:00Z")));
    const names = ["a", "b", "c"];
    const seen = new Set<string>();
    for (let d = 1; d <= 3; d++) classicPicksFor(new Date(Date.UTC(2026, 0, d)), 2, names).forEach((n) => seen.add(n));
    expect(seen.size).toBe(3);
  });
  it("returns no duplicates in one day and handles empty input", () => {
    const p = classicPicksFor(new Date("2027-01-01T00:00:00Z"), 8);
    expect(new Set(p).size).toBe(8);
    expect(classicPicksFor(new Date(), 3, [])).toEqual([]);
  });
});
