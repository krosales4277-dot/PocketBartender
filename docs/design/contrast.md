# Contrast results

Source of truth: `src/styles/tokens.css`. Checked by `tests/unit/contrast.test.ts` (WCAG 2.x formula) in four configurations: dark, light (`prefers-color-scheme`), `data-theme="dark"` and `data-theme="light"`. The test could not be run by Sable in this session (no shell); values were also worked out by hand, so QA must run `npx vitest run tests/unit/contrast.test.ts` before sign-off.

| Pair | Required | Dark | Light |
|---|---|---|---|
| text, muted text on bg / surface / raised surface | 4.5:1 | pass | pass |
| link (peach / deep coral) on bg / surface / raised | 4.5:1 | pass | pass |
| aqua link on bg / surface | 4.5:1 | pass | pass |
| danger, success, warn, gold (deco) as text on bg / surface (raised too, except gold) | 4.5:1 | pass | pass |
| on-accent on coral; on-accent-2 on aqua | 4.5:1 | pass | pass |
| coral, aqua, gold, focus ring as UI parts on bg and surface | 3:1 | pass | pass |
| muted text colour as chip outline on surface | 3:1 | pass | pass |
| diff: text and `+` / `-` markers on added / removed tinted rows (over surface and bg) | 4.5:1 | pass | pass |
| text and muted text on regular and thick glass over white and over black content | 4.5:1 | pass | pass |
| white icon on clear glass over 55 % dim over a white photo | 3:1 | pass | n/a (same) |
| Opaque fallbacks (surface, raised surface) | 4.5:1 | pass | pass |

Known limit (by design): link colour on regular glass is not guaranteed in light mode over a black page (about 4.1:1). Links are never placed on glass.

Fallbacks: no `backdrop-filter`, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` switch regular, thick and clear glass to opaque surface colours, remove the dim layer and the atmosphere gradient; More Contrast adds a 2 px text-colour border and uses the text colour for borders.

Not colour alone: chips (icon + dashed/dotted outline), score (number + word), alcohol label (icon + text), diff (`+` / `-` markers + hidden words), errors (icon + sentence).
