import { describe, expect, it } from "vitest";
import { DEFAULT_PICK_COUNT, IBA_CLASSICS, classicPicksFor, dayNumber } from "../../src/data/classic-picks";

const ids = IBA_CLASSICS.map((c) => c.id);
const idOf = (name: string) => IBA_CLASSICS.find((c) => c.name === name)?.id;

describe("classic picks table", () => {
  it("has unique ids and unique names, and every id is numeric", () => {
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(IBA_CLASSICS.map((c) => c.name)).size).toBe(IBA_CLASSICS.length);
    for (const c of IBA_CLASSICS) expect(c.id).toMatch(/^\d+$/);
    expect(IBA_CLASSICS).toHaveLength(62);
  });
  it("drops names with no TheCocktailDB record", () => {
    const names = IBA_CLASSICS.map((c) => c.name);
    for (const n of ["Brandy Crusta", "Hanky Panky", "Vieux Carre", "Vieux Carré"]) expect(names).not.toContain(n);
  });
  it("uses the live-verified ids for the corrected names", () => {
    expect(idOf("Martinez")).toBe("17256");
    expect(idOf("The Last Word")).toBe("17247");
    expect(idOf("Ramos Fizz")).toBe("178367");
    expect(idOf("Planter's Punch")).toBe("17191");
    expect(idOf("Tuxedo Cocktail")).toBe("12420");
    expect(idOf("Margarita")).toBe("11007");
  });
});

describe("daily rotation", () => {
  it("is deterministic for the same UTC date, whatever the time of day", () => {
    const a = classicPicksFor(new Date("2026-11-28T00:00:01Z"));
    const b = classicPicksFor(new Date("2026-11-28T23:59:59Z"));
    expect(a).toEqual(b);
    expect(a).toHaveLength(DEFAULT_PICK_COUNT);
  });
  it("returns the expected ids for specific days", () => {
    expect(classicPicksFor(new Date("2026-11-28T12:00:00Z"))).toEqual(["17196", "11288", "11006", "11005", "17212"]);
    expect(classicPicksFor(new Date("2026-11-29T12:00:00Z"))).toEqual(["17197", "11410", "17200", "11462", "13971"]);
  });
  it("advances by count each day and wraps around a short list", () => {
    const list = ["a", "b", "c"].map((id) => ({ name: id, id }));
    const day = (d: number) => classicPicksFor(new Date(Date.UTC(2026, 0, d)), 2, list);
    expect(day(1)).not.toEqual(day(2));
    expect(new Set([...day(1), ...day(2), ...day(3)]).size).toBe(3);
  });
  it("returns no duplicates in one day, and the whole list once when count exceeds its length", () => {
    const p = classicPicksFor(new Date("2027-01-01T00:00:00Z"), 8);
    expect(new Set(p).size).toBe(8);
    const all = classicPicksFor(new Date("2027-01-01T00:00:00Z"), 1000);
    expect(all).toHaveLength(IBA_CLASSICS.length);
    expect(new Set(all).size).toBe(IBA_CLASSICS.length);
  });
  it("handles empty input, zero and negative counts", () => {
    expect(classicPicksFor(new Date(), 3, [])).toEqual([]);
    expect(classicPicksFor(new Date(), 0)).toEqual([]);
    expect(classicPicksFor(new Date(), -2)).toEqual([]);
  });
  it("handles dates before 1970 without a negative index", () => {
    const p = classicPicksFor(new Date("1969-06-01T00:00:00Z"));
    expect(p).toHaveLength(5);
    for (const id of p) expect(ids).toContain(id);
  });
  it("is correct in a far-east time zone (TZ=Pacific/Kiritimati, UTC+14)", () => {
    const before = process.env.TZ;
    process.env.TZ = "Pacific/Kiritimati";
    try {
      // 23:30 UTC on 28 Nov is already 29 Nov local time there; the pick must still be the 28 Nov one.
      expect(dayNumber(new Date("2026-11-28T23:30:00Z"))).toBe(20785);
      expect(classicPicksFor(new Date("2026-11-28T23:30:00Z"))).toEqual(["17196", "11288", "11006", "11005", "17212"]);
      expect(classicPicksFor(new Date("2026-11-29T00:30:00Z"))).toEqual(["17197", "11410", "17200", "11462", "13971"]);
    } finally {
      if (before === undefined) delete process.env.TZ; else process.env.TZ = before;
    }
  });
});
