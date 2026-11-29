# Contrast results

Source of truth: `src/styles/tokens.css`. Checked by `tests/unit/contrast.test.ts` (WCAG 2.x formula) in four configurations: dark, light (`prefers-color-scheme`), `data-theme="dark"` and `data-theme="light"`.

**Run status (honest note).** This round's session had no shell tool, so `npx vitest run tests/unit/contrast.test.ts` could NOT be run by Sable. Every new row below was worked out by hand with the same formula (values quoted where they are close to the limit); `qa-engineer` or the orchestrator must run the command before sign-off.

| Pair | Required | Dark | Light | Notes |
|---|---|---|---|---|
| text, muted text on bg / surface / raised | 4.5:1 | pass | pass | |
| link (peach / deep coral), aqua link on bg / surface / raised | 4.5:1 | pass | pass | |
| danger, success, warn, gold as text on bg / surface (raised too, except gold) | 4.5:1 | pass | pass | |
| on-accent on coral; on-accent-2 on aqua | 4.5:1 | pass | pass | |
| coral, aqua, gold, focus ring as UI parts on bg and surface | 3:1 | pass | pass | |
| muted text colour as chip outline on surface | 3:1 | pass | pass | |
| diff text and `+` / `-` markers on tinted rows over surface and bg | 4.5:1 | pass | pass | |
| **NEW** diff text, markers and muted line numbers on tinted rows over **raised** | 4.5:1 | pass (min 5.4) | pass (min 4.9) | by hand |
| text and muted text on regular and thick glass over white and black | 4.5:1 | pass | pass | |
| **NEW** link and aqua link on **thick glass** (sheets) over white and over black | 4.5:1 | pass | pass (about 5.5 over black, 6.6 over white) | by hand; this is why links are allowed in sheets |
| **NEW** footer link row: link, aqua link, text, muted over the aqua and the sunset glow on `--color-bg` | 4.5:1 | pass (muted 7.3 to 7.8) | pass (link 4.86 on the sunset glow, the lowest) | glow alpha parsed from tokens |
| **NEW** control outline `--color-border-strong` on bg / surface / raised / thick glass | 3:1 | pass (raised 3.53, thick glass over white 3.55) | pass (about 4.0 to 4.7, thick glass over black 3.95) | the old `--color-border` (alpha 0.14) is for decoration only |
| **NEW** segmented selected fill (coral) vs its raised track; label on selected | 3:1 / 4.5:1 | pass | pass (coral on raised 4.48) | |
| **NEW** toggle: off thumb (muted) on raised track; on thumb vs on track | 3:1 | pass | pass | |
| **NEW** score ring colours (success, warn, muted) on surface and raised; number on raised | 3:1 / 4.5:1 | pass | pass | |
| **NEW** status icons (success, warn, danger, aqua, coral) on raised | 3:1 | pass | pass (lowest: coral 4.48) | |
| **NEW** "Continue with Google" label on its fill; its outline on thick glass | 4.5:1 / 3:1 | pass | pass (outline 3.8 over black) | Google button colours per Google's guidelines (Juno, 2026-11-29) |
| **NEW** toast text (`--color-text`) on regular glass over white and black (action uses text colour + underline) | 4.5:1 | pass | pass | |
| white icon on clear glass over 55 % dim over a white photo | 3:1 | pass | n/a (same) | |
| Opaque fallbacks (surface, raised surface) | 4.5:1 | pass | pass | |

**Structure checks (in the same test file):** the forced-colours block maps every `--color-*` token; both manual theme blocks set the atmosphere, sunburst and strong border (before this round a forced theme kept the other theme's gradient); reduced motion zeroes `--dur-fast`, `--dur-base`, `--dur-slow`, `--dur-spin`, `--dur-shimmer`; the tab bar label size is capped by `3.2vw`.

**Link rule.** Link colours are **not** allowed on regular or clear glass (light regular glass over a black page measures about 4.1:1). They are allowed on solid surfaces, on thick glass (tested above) and in the footer row. In regular-glass controls (toast action) the label is `--color-text`, underlined, with an icon.

Fallbacks: no `backdrop-filter`, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` switch regular, thick and clear glass to opaque surface colours, remove the dim layer and the atmosphere; More Contrast adds a 2 px text-colour border and uses the text colour for both border tokens. Forced colours maps every token to a system colour (Canvas, CanvasText, Highlight, LinkText, ButtonFace/ButtonText for the Google button), glass to Canvas with a 1 px CanvasText border, and removes shadows, tints and gradients (the browser enforces its own contrast there).

Not colour alone: chips (icon + dashed/dotted outline), score (number + hidden words, ring is decoration), alcohol label (icon + text), segmented selection (check icon + `aria-checked`), toggle on state (check in the thumb), diff (`+` / `-` markers + hidden words), errors and blockers (icon + sentence), status chips (word + icon), tool lines (icon + words).

Unmeasured (needs a browser): the five-tab bar at 320 px (estimated 59 px per tab, "Favourites" about 54 px at 10.2 px; see visual-spec 4.2) and the real rendering of glass over live photos.
