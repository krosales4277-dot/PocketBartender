// Checks 03-type-scale.css against the HIG table (pt ≈ CSS px at 1x): sizes, leading, 11 px minimum,
// and no light weights. Run: node 03-check-type-scale.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const css = readFileSync(new URL("./03-type-scale.css", import.meta.url), "utf8");
const rem = (name: string) => parseFloat(css.match(new RegExp(`--${name}:\\s*([\\d.]+)rem`))![1]) * 16;
const HIG: Record<string, [number, number]> = { "large-title": [34, 41], title1: [28, 34], title2: [22, 28], title3: [20, 25], headline: [17, 22],
  body: [17, 22], callout: [16, 21], subhead: [15, 20], footnote: [13, 18], caption1: [12, 16], caption2: [11, 13] };
for (const [style, [size, lead]] of Object.entries(HIG)) {
  assert.equal(rem(`text-${style}`), size, `${style} size`);
  assert.equal(rem(`lh-${style}`), lead, `${style} leading`);
  assert.ok(rem(`text-${style}`) >= 11, "HIG minimum 11 pt");
}
const weights = [...css.matchAll(/--weight-[a-z]+:\s*(\d+)/g)].map(m => +m[1]);
assert.ok(weights.every(w => w >= 400), "avoid Ultralight/Thin/Light");
assert.ok(!/px;/.test(css), "rem only, so text scales with user settings");
console.log(`PASS 03-type-scale: ${Object.keys(HIG).length} HIG text styles match; min 11 px; weights ≥ 400`);
