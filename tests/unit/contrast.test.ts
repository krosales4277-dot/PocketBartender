// WCAG contrast of every text pair in src/styles/tokens.css, both themes, incl. text on glass over
// the worst-case background (design-system-tokens, accessibility-wcag22).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
const block = (start: string) => { const i = css.indexOf(start); return css.slice(i, css.indexOf("\n}", i)); };
type RGBA = [number, number, number, number];

function vars(text: string): Map<string, RGBA> {
  const out = new Map<string, RGBA>();
  for (const m of text.matchAll(/(--[a-z-]+):\s*(#[0-9a-f]{6}|rgb\([^)]*\))/gi)) {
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

for (const [name, t] of [["dark", dark], ["light", light]] as const) {
  describe(`${name} theme contrast`, () => {
    const c = (k: string) => { const v = t.get(k); if (!v) throw new Error(`missing ${k}`); return v; };
    it.each([
      ["--color-text", "--color-bg"], ["--color-text", "--color-surface"], ["--color-text", "--color-surface-raised"],
      ["--color-text-muted", "--color-bg"], ["--color-text-muted", "--color-surface"], ["--color-text-muted", "--color-surface-raised"],
      ["--color-link", "--color-bg"], ["--color-link", "--color-surface"], ["--color-on-accent", "--color-accent"],
    ])("%s on %s ≥ 4.5:1", (fg, bg) => {
      expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5);
    });
    it("focus ring ≥ 3:1 against bg and surface", () => {
      expect(ratio(c("--color-focus"), c("--color-bg"))).toBeGreaterThanOrEqual(3);
      expect(ratio(c("--color-focus"), c("--color-surface"))).toBeGreaterThanOrEqual(3);
    });
    it("text and muted text on regular glass ≥ 4.5:1 over white and black content", () => {
      for (const under of [WHITE, BLACK]) {
        const glass = over(c("--glass-regular-bg"), under);
        expect(ratio(c("--color-text"), glass)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c("--color-text-muted"), glass)).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}
