import { describe, expect, it } from "vitest";
import { AGE_NOTICE_KEY, markAgeNoticeSeen, shouldShowAgeNotice, type KeyValueStore } from "../../src/lib/age-notice";

const memory = (): KeyValueStore => { const m = new Map<string, string>(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v) }; };
const broken: KeyValueStore = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };

describe("age notice", () => {
  it("shows on first launch and not after it is dismissed", () => {
    const s = memory();
    expect(shouldShowAgeNotice(s)).toBe(true);
    markAgeNoticeSeen(s);
    expect(s.getItem(AGE_NOTICE_KEY)).toBe("seen");
    expect(shouldShowAgeNotice(s)).toBe(false);
  });
  it("keeps showing when storage is unavailable, and never throws", () => {
    expect(shouldShowAgeNotice(null)).toBe(true);
    expect(shouldShowAgeNotice(broken)).toBe(true);
    expect(() => markAgeNoticeSeen(broken)).not.toThrow();
  });
});
