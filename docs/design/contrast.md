# Contrast results

Source of truth: `src/styles/tokens.css`. Checked automatically by `tests/unit/contrast.test.ts` (WCAG 2.x formula) on every build.

| Pair | Required | Dark | Light |
|---|---|---|---|
| text, muted text, link on bg / surface / raised surface | 4.5:1 | pass | pass |
| on-accent label on accent (active tab, primary button) | 4.5:1 | pass | pass |
| focus ring on bg and surface | 3:1 | pass | pass |
| text and muted text on regular glass over white **and** black content | 4.5:1 | pass | pass |

Fallbacks: no `backdrop-filter`, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` switch glass to the opaque surface colour.
