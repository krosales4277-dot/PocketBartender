// Checks text contrast for our tokens against the WORST background behind glass
// (glass alpha-composited over pure white and pure black content), using the WCAG formula.
// HIG minimums: 4.5:1 for text up to 17 pt, 3:1 for 18 pt+ or bold. Run: node 01-check-contrast.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type RGB = [number, number, number];
const css = readFileSync(new URL("./01-glass-tokens.css", import.meta.url), "utf8");
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*([^;]+);`))![1].trim();
const hex = (h: string): RGB => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)) as RGB;
const rgba = (s: string): [RGB, number] => { const m = s.match(/rgb\((\d+) (\d+) (\d+)(?: \/ ([\d.]+))?\)/)!; return [[+m[1], +m[2], +m[3]], m[4] ? +m[4] : 1]; };
const over = ([fg, a]: [RGB, number], bg: RGB): RGB => fg.map((c, i) => c * a + bg[i] * (1 - a)) as RGB;
const lum = (c: RGB) => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const ratio = (a: RGB, b: RGB) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

const WHITE: RGB = [255, 255, 255], BLACK: RGB = [0, 0, 0];
const text = hex(token("color-text")), muted = hex(token("color-text-muted"));
const regular = rgba(token("glass-regular-bg"));
const worstRegular = Math.min(ratio(text, over(regular, WHITE)), ratio(text, over(regular, BLACK)));
const worstRegularMuted = Math.min(ratio(muted, over(regular, WHITE)), ratio(muted, over(regular, BLACK)));

// Clear glass is only for icon-only controls, always with the dim layer under it.
// Non-text UI needs 3:1 (WCAG 1.4.11). Check with our dim token and with HIG's suggested 35%.
const dimmedBy = (dim: [RGB, number], bg: RGB) => over(rgba(token("glass-clear-bg")), over(dim, bg));
const worstClear = Math.min(ratio(text, dimmedBy(rgba(token("glass-dim")), WHITE)), ratio(text, dimmedBy(rgba(token("glass-dim")), BLACK)));
const clearWith35 = ratio(text, dimmedBy([BLACK, 0.35], WHITE));

const accentLabel = ratio(hex(token("color-on-accent")), hex(token("color-accent")));
const bodyOnSurface = ratio(text, hex(token("color-surface")));

const rows: [string, number, number][] = [
  ["text on regular glass (worst case)", worstRegular, 4.5],
  ["muted text on regular glass (worst case)", worstRegularMuted, 4.5],
  ["icon on clear glass + dim layer (worst case, non-text 3:1)", worstClear, 3],
  ["label on amber primary button", accentLabel, 4.5],
  ["body text on surface", bodyOnSurface, 4.5],
];
for (const [name, r, min] of rows) { console.log(`${r.toFixed(2).padStart(6)}:1  ${r >= min ? "ok " : "LOW"}  ${name}`); assert.ok(r >= min, name); }
assert.ok(clearWith35 < 3, "HIG's suggested 35% dim is not enough over a pure-white photo");
console.log(`PASS 01-glass-tokens: text pairs ≥ 4.5:1, clear-glass icons ≥ 3:1; HIG's 35% dim alone would give ${clearWith35.toFixed(2)}:1`);
