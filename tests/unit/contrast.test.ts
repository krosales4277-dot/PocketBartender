// WCAG contrast of every text pair in src/styles/tokens.css, both themes (media query and [data-theme]),
// incl. text on glass over the worst-case background and the opaque fallbacks (design-system-tokens, accessibility-wcag22).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
const block = (start: string) => {
  const i = css.indexOf(start);
  if (i < 0) throw new Error(`block not found: ${start}`);
  return css.slice(i, css.indexOf("\n}", i));
};
type RGBA = [number, number, number, number];

function vars(text: string): Map<string, RGBA> {
  const out = new Map<string, RGBA>();
  for (const m of text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^)]*\))/gi)) {
    const v = m[2] as string;
    if (v.startsWith("#")) out.set(m[1] as string, [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1) as RGBA);
    else { const n = v.match(/[\d.]+/g)!.map(Number); out.set(m[1] as string, [n[0]!, n[1]!, n[2]!, n[3] ?? 1]); }
  }
  return out;
}
const lum = ([r, g, b]: RGBA) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as RGBA;
const WHITE: RGBA = [255, 255, 255, 1], BLACK: RGBA = [0, 0, 0, 1];

const dark = vars(block(":root {"));
const light = new Map([...dark, ...vars(block("@media (prefers-color-scheme: light)"))]);
const darkManual = new Map([...dark, ...vars(block(':root[data-theme="dark"]'))]);
const lightManual = new Map([...dark, ...vars(block(':root[data-theme="light"]'))]);

const themes = [["dark", dark], ["light", light], ["data-theme=dark", darkManual], ["data-theme=light", lightManual]] as const;

for (const [name, t] of themes) {
  describe(`${name} theme contrast`, () => {
    const c = (k: string) => { const v = t.get(k); if (!v) throw new Error(`missing ${k}`); return v; };
    const solid = (k: string, under = "--color-surface") => over(c(k), c(under));

    it.each([
      ["--color-text", "--color-bg"], ["--color-text", "--color-surface"], ["--color-text", "--color-surface-raised"],
      ["--color-text-muted", "--color-bg"], ["--color-text-muted", "--color-surface"], ["--color-text-muted", "--color-surface-raised"],
      ["--color-link", "--color-bg"], ["--color-link", "--color-surface"], ["--color-link", "--color-surface-raised"],
      ["--color-link-2", "--color-bg"], ["--color-link-2", "--color-surface"],
      ["--color-danger", "--color-bg"], ["--color-danger", "--color-surface"], ["--color-danger", "--color-surface-raised"],
      ["--color-success", "--color-bg"], ["--color-success", "--color-surface"], ["--color-success", "--color-surface-raised"],
      ["--color-warn", "--color-bg"], ["--color-warn", "--color-surface"], ["--color-warn", "--color-surface-raised"],
      ["--color-deco", "--color-bg"], ["--color-deco", "--color-surface"],
      ["--color-on-accent", "--color-accent"], ["--color-on-accent-2", "--color-accent-2"],
    ])("%s on %s >= 4.5:1", (fg, bg) => {
      expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5);
    });

    it("accent and aqua as UI parts (outline, ring, icon) >= 3:1 against bg and surface", () => {
      for (const k of ["--color-accent", "--color-accent-2", "--color-deco", "--color-focus"]) {
        expect(ratio(c(k), c("--color-bg")), k).toBeGreaterThanOrEqual(3);
        expect(ratio(c(k), c("--color-surface")), k).toBeGreaterThanOrEqual(3);
      }
    });

    it("component borders that carry meaning (chip outline) >= 3:1: muted text colour on surface", () => {
      expect(ratio(c("--color-text-muted"), c("--color-surface"))).toBeGreaterThanOrEqual(3);
    });

    it("diff rows: text and +/- markers on the tinted row >= 4.5:1", () => {
      for (const [tint, marker] of [["--color-diff-add-bg", "--color-diff-add"], ["--color-diff-del-bg", "--color-diff-del"]] as const) {
        for (const base of ["--color-surface", "--color-bg"]) {
          const row = solid(tint, base);
          expect(ratio(c("--color-text"), row), `${tint} text on ${base}`).toBeGreaterThanOrEqual(4.5);
          expect(ratio(c(marker), row), `${marker} on ${base}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("text and muted text on regular and thick glass >= 4.5:1 over white and black content", () => {
      for (const g of ["--glass-regular-bg", "--glass-thick-bg"]) {
        for (const under of [WHITE, BLACK]) {
          const glass = over(c(g), under);
          expect(ratio(c("--color-text"), glass), `${g} text`).toBeGreaterThanOrEqual(4.5);
          expect(ratio(c("--color-text-muted"), glass), `${g} muted`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("active tab: on-accent label on accent inside regular glass stays >= 4.5:1 (accent is opaque)", () => {
      expect(ratio(c("--color-on-accent"), c("--color-accent"))).toBeGreaterThanOrEqual(4.5);
    });

    it("opaque fallbacks (reduced transparency, more contrast, no backdrop-filter) use surface colours that pass", () => {
      // Fallback blocks assign var(--color-surface) / var(--color-surface-raised); verify those exact pairs.
      expect(css).toMatch(/prefers-reduced-transparency: reduce[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      expect(css).toMatch(/prefers-contrast: more[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      expect(css).toMatch(/@supports not[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      for (const k of ["--color-text", "--color-text-muted", "--color-link"]) {
        expect(ratio(c(k), c("--color-surface"))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c(k), c("--color-surface-raised"))).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}

describe("clear glass (icon-only controls over photos)", () => {
  it("white icon on clear glass + 55% dim >= 3:1 over a white photo", () => {
    const bg = over(dark.get("--glass-dim")!, WHITE);
    const glass = over(dark.get("--glass-clear-bg")!, bg);
    expect(ratio(WHITE, glass)).toBeGreaterThanOrEqual(3);
  });
});
