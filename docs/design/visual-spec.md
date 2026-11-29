# Visual spec: classy Miami, Liquid Glass

Owner: Sable. Tokens: `src/styles/tokens.css` (single source). Icons: `src/assets/icons.svg`. Contrast results: `docs/design/contrast.md` (`tests/unit/contrast.test.ts`). Flows and copy: Wren (`app-flows.md`, `copy.md`). Build: `mobile-pwa-expert` (Kit, screens) and `agent-console-engineer` (Theo, console).
Binding decisions used here: D7, D8 and its follow-ups (fixed score scale, bands Great 80 / Good 40 / Partial; tab label "Favourites"; tab bar hidden on console chat and proposal pages; Google "G" on Continue with Google; Agents page at `/console`).

## 1. Look in one paragraph
Deep-ocean navy at night, a sunset coral/peach accent for the one main action per screen, aqua as the optional "you have it" second accent, and thin gold Art Deco hairlines. Drink photos are the hero. Glass floats only on controls and navigation. Content (recipes, lists, chat text, diffs) sits on solid surfaces. Light mode is warm sand and white with deeper coral and teal. System fonts only (CSP is `'self'`, and no inline `style` attributes: every value comes from a class and a token; dynamic numbers use SVG attributes or `data-` plus classes).

Rules of restraint:
* Coral is for the primary action, the active tab and "selected". Aqua is for "have / ready" states only. Never both in one control.
* Art Deco appears in three places only: a gold hairline (`--deco-rule`) under the page title and above the tab bar region, one stepped-corner hero (`--clip-deco`: the Snap hero or the top recipe), and a faint sunburst (`--deco-sunburst`) behind the empty state. No other ornament.
* Display type (`--font-display`) for drink names and large titles; everything else `--font-sans`. Small-caps labels: `text-transform: uppercase; letter-spacing: var(--tracking-caps)` applied by CSS only (the HTML text stays in normal case so screen readers read words, not letters).
* Page background: `background: var(--color-bg) var(--bg-atmosphere) fixed` on `body`. It is `none` under Reduce Transparency, More Contrast and forced colours.

### The link rule (restated)
* **No `--color-link` / `--color-link-2` on regular glass or clear glass.** On light regular glass over a black page it measures about 4.1:1.
* Allowed: on solid surfaces (`--color-bg`, `--color-surface`, `--color-surface-raised`), on **thick** glass (sheets), and in the footer link row over the page atmosphere. All of these are covered by `contrast.test.ts` (thick glass over white and over black, footer row over the aqua and sunset glows, both themes, both ways of choosing the theme).
* Inside regular-glass controls (toast action, tab bar, header) use `--color-text` plus an underline and an icon. Links are always underlined (colour is never the only cue).

## 2. Materials
| Level | Tokens | Use | Never |
|---|---|---|---|
| Regular glass | `--glass-regular-bg/-filter`, `--glass-edge`, `--glass-border`, `--glass-shadow` | Header, tab bar, toasts, chat composer, action bar, Snap button | Body text, recipe, list rows, links |
| Thick glass | `--glass-thick-bg/-filter` | Sheets, menus, welcome card, anything with paragraphs (links allowed) | Cards in the content layer |
| Clear glass | `--glass-clear-bg/-filter` over `--glass-dim` | Icon-only buttons on drink photos (back, Help, favourite) | Text labels |
| Solid | `--color-surface`, `--color-surface-raised` | Cards, chat bubbles, diff, inputs, banners | |

Glass recipe: `background: var(--glass-regular-bg); backdrop-filter: var(--glass-regular-filter); -webkit-backdrop-filter: same; box-shadow: var(--glass-edge), var(--glass-border), var(--glass-shadow)`.
Fallbacks (all in tokens): no `backdrop-filter`, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` turn glass into `--color-surface`, drop the dim layer and atmosphere; More Contrast adds a 2 px `--color-text` border and uses the text colour for `--color-border` and `--color-border-strong`.
**Forced colours** (`@media (forced-colors: active)` in tokens): every colour token maps to a system colour (Canvas, CanvasText, Highlight/HighlightText, LinkText), glass becomes Canvas with a 1 px CanvasText border, shadows, tints, atmosphere and gradients go away. Component rules for Kit: (a) every surface, card, chip, input and button keeps `border: 1px solid transparent` (it turns into a visible CanvasText border in this mode); (b) never carry meaning in `box-shadow`, background tint or gradient only; (c) selected states always have a check icon or text; (d) the score ring uses SVG `stroke` (a system colour in this mode) and the number carries the value; (e) keep focus outlines (`outline`, not `box-shadow`).

## 3. Shared state rules
Every interactive element: min 44x44 (`--target-min`). Neutral outlines of controls use `--color-border-strong` (3:1 or better), never `--color-border` (that one is for decorative hairlines).
| State | Treatment |
|---|---|
| Default | As specified per component |
| Hover (pointer only, `@media (hover: hover)`) | Surface steps up one level (`--color-surface` to `--color-surface-raised`); accent buttons get `filter: brightness(1.06)` |
| Pressed | `transform: scale(0.97)`, `--dur-fast`, `--ease-spring` |
| Focus-visible | `outline: 3px solid var(--color-focus); outline-offset: 2px`, never clipped (no `overflow: hidden` or `clip-path` on a focusable element) and never hidden under chrome: `html { scroll-padding-top: var(--scroll-pad-top); scroll-padding-bottom: var(--scroll-pad-bottom) }` |
| Disabled | `opacity: .5` is not enough alone: also `cursor: not-allowed`, no hover/press, and the reason is visible text nearby (`aria-describedby`). Disabled text stays at least 3:1 |
| Loading | Label stays, 16 px spinner replaces the icon (`icon-spinner`, `animation: spin var(--dur-spin) linear infinite`), `aria-busy="true"`, control not removed. Reduced motion: duration is 0, a static arc stays |
| Error | `--color-danger` text plus an icon and a sentence; 2 px `--color-danger` border; never colour alone |

**Scroll padding (WCAG 2.4.11).** Base: top `--scroll-pad-top` (header + space-4), bottom `--scroll-pad-bottom` (tab bar + space-7). Extra while shown, each set by `html:has(...)` or a class on `<html>` that Kit toggles: toast visible adds `--toast-clearance` to the bottom; offline banner visible adds `--banner-clearance` to the top; proposal screens (no tab bar) use `calc(var(--actionbar-height) + var(--space-4) + env(safe-area-inset-bottom))` for the bottom; console chat uses the composer height (Kit measures it into a CSS custom property set from a class, not an inline style, or uses a fixed `--composer-max` equal to the 6-line cap, 9rem).

## 4. Components

### 4.1 Header (top)
Regular glass bar, `--header-height`, sticky, safe-area top padding. **Back, title, Help only** (no account icon: sign-in lives in Settings and in sheets; no Favourite here).
* Left: Back (icon `chevron-back`, 44 px) on drill-down screens, empty slot otherwise (keeps the title centred).
* Centre: page title (`--text-headline` semibold; `--font-display` on Home).
* Right: **Help** (icon `help`, 44 px, accessible name "How it works") on **every** screen, same place (WCAG 3.2.6), including the recipe header.
| State | Spec |
|---|---|
| Default | Glass, `--glass-edge`, gold hairline `--deco-rule` 1 px under it |
| Scrolled | Shadow fades from none to `--glass-shadow` (150 ms) |
| Over a photo (recipe) | Back and Help are icon-only **clear glass** over `--glass-dim` (white icons, 3:1 measured); the header itself uses regular glass always (decision: the shipped build stays; no transparent-until-scrolled bar, so the title never needs to fade in). **Favourite moves onto the photo** (4.7), not the header |
| Offline | The offline banner (4.14) sits directly under the header; the header itself does not change |
| Console chat / proposal | Same header; Back goes to Agents list or chat |
| Fallback | Opaque surface |

### 4.2 Tab bar (5 tabs)
Home, Snap, My bar, Favourites, Settings. Floating regular-glass pill (`.tabbar`). Icon 24 px (`home`, `camera`, `bottle`, `heart`, `cog`) over a label, always both. Hidden on console chat and proposal pages and under sheets.
| State | Spec |
|---|---|
| Default | `--color-text-muted` icon and label |
| Active (`aria-current="page"`) | Coral pill `--color-accent`, `--color-on-accent` icon and label (4.5:1) |
| Hover | Raised-surface 40 % |
| Pressed | scale .96 |
| Focus-visible | Ring with 2 px offset, drawn outside the pill (the bar has no `overflow: hidden`) |
| Badge | 20 px aqua dot, `--color-on-accent-2` number, count in the link's `aria-label` |
| Fallback | Opaque surface; More Contrast 2 px border |

**Five tabs at 320 px (numbers).** Label font: `font-size: var(--tabbar-label-size)` = `min(var(--text-caption2), 3.2vw)` (11 px at 344 px and wider, 10.2 px at 320 px; it follows text size but a 200 % zoom cannot grow it past the viewport cap). Label `white-space: nowrap`, weight semibold, no ellipsis (a hidden tab name is not allowed).
| Viewport | Bar inset (each side) | Bar padding | Gap | Width per tab | Label | "Favourites" (about 0.53 em per character) |
|---|---|---|---|---|---|---|
| 320 | `--space-2` (8) | `--space-1` (4) | 0 | (320 - 16 - 8) / 5 = **59.2 px** | 10.2 px | about 54 px: fits with about 5 px spare |
| 360 | `--space-3` (12) | `--space-1` (4) | 0 | (360 - 24 - 8) / 5 = **65.6 px** | 11 px | about 58 px: fits |
| 390 and wider | `--space-3` | `--space-2` (8) | `--space-1` | (390 - 24 - 16 - 16) / 5 = **66.8 px** | 11 px | fits |
Rules at 320: the tab link has `padding-inline: 0` and `min-width: 0` (the old `min-width: var(--target-min)` is fine, 59 > 44); height stays 56 px inside the 64 px bar (target is at least 44 on both axes). Apply the 320 rules with `@media (max-width: 359.98px)`. **These widths are estimated from average glyph width and were not measured in a browser** (no browser available in this session): Kit takes a 320 x 568 screenshot (dark, light, Dynamic Type/200 % text) and, if "Favourites" touches the pill edge, lowers the cap to `3vw` in the token (one-line change) rather than shortening the word.

### 4.3 Buttons
Pill, `--target-min` high, `--weight-semibold`. Icon-only buttons need an accessible name.
| Kind | Look |
|---|---|
| Primary | `--color-accent` bg, `--color-on-accent` label. One per screen |
| Secondary | `--color-surface-raised`, `--color-text`, 1 px `--color-border-strong` |
| Tertiary / text | transparent, `--color-link` label, always underlined; **on solid surfaces and thick glass only** (on regular glass use the glass-action pattern in 4.15) |
| Aqua ("Use these ingredients") | `--color-accent-2` bg, `--color-on-accent-2` label; never next to a primary on the same screen |
| Destructive | secondary look, `--color-danger` label, `trash` icon; confirm in a sheet |
| Icon-only on photo | Clear glass over dim, white icon, 3:1 |
| Continue with Google | `--google-bg`, `--google-fg`, 1 px `--google-border`, pill, min 44 high, official `src/auth/google-g.png` as `<img>` 20 px (`alt=""`, never recoloured) then "Continue with Google" with 12 px gap, label semibold. Top of the sign-in sheet. Hover: `filter: brightness(.97)` |
States for every kind: default, hover, pressed, focus-visible, disabled, loading, error (the error shows in a message next to it, not in the button). Forced colours: 1 px transparent border on all kinds.

### 4.4 Segmented control (Home "This week | This month", Favourites "All | Alcoholic | Non-alcoholic")
A **radio group**, not tabs and not toggle buttons.
* Markup: `<div role="radiogroup" aria-label="...">` with native `<input type="radio" class="visually-hidden">` + `<label>` per option (or `role="radio"` with `aria-checked`); roving focus: one tab stop, **Left/Right and Up/Down arrows move focus and select**, Home/End jump, Space selects (WCAG keyboard).
* Container: `--color-surface-raised`, 1.5 px `--color-border-strong`, `--radius-pill`, padding `--space-1`, `display: flex; flex-wrap: wrap; gap: var(--space-1)`.
* Segment: min 44 x 44, `flex: 1 1 8rem` (so at 200 % text zoom or with long labels the segments **wrap onto rows**, each full width, instead of overflowing), `--text-subhead`, `--color-text`.
* **Selected** = coral: `--color-accent` fill, `--color-on-accent` label, a leading 16 px `check` icon, `aria-checked="true"` (native `checked`). Not the aqua "have" colour. Forced colours: Highlight fill plus the check.
* Pressed: scale .97. Hover (unselected): raised to surface. Focus-visible: 3 px ring on the segment (container has no overflow clip). Disabled: 50 % plus reason text.
* Changing the option announces the result in a polite live region (Wren's `home.fav.announce.*`); focus stays on the control.

### 4.5 Toggle and checkbox
**Toggle (switch)** (e.g. "Mocktails only by default"): native `<input type="checkbox" role="switch">`; the whole row is the label, min 48 high. Track 51 x 31, thumb 27. This is a **custom switch** (native checkbox with `appearance: none`, drawn track and thumb), sized 51 x 31 to match the iOS switch; it is not the browser's default control, so the track needs its own `--color-border-strong` outline (3:1) and the thumb must stay visible in forced colours (see the forced-colours rules in section 6).
| State | Off | On |
|---|---|---|
| Track | `--color-surface-raised`, 1.5 px `--color-border-strong` | `--color-accent` |
| Thumb | `--color-text-muted`, left | `--color-on-accent`, right, with a 16 px `check` icon in `--color-accent` (not colour alone) |
| Pressed | thumb grows 4 px | same |
| Focus-visible | 3 px ring around the track | same |
| Disabled | 50 %, reason text | same |
Reduced motion: the thumb jumps (duration is 0).

**Checkbox** ("Save these to My bar"): native `<input type="checkbox">` visually replaced; box 24 px (the label row is the 44 px target, whole row tappable), `--radius-s`, 2 px `--color-border-strong`. Checked: `--color-accent` fill with `--color-on-accent` `check`. Focus ring on the box. Error: 2 px danger border plus text. Default is unchecked (Wren: nothing is saved unless chosen).

### 4.6 Inputs and the combobox
Solid `--color-surface-raised`, **1 px `--color-border-strong`**, `--radius-m`, min 48 high, font at least 16 px, visible label above (placeholder is a hint only), `autocomplete` per field.
| State | Spec |
|---|---|
| Hover | border `--color-text-muted` |
| Focus | 3 px focus ring plus border `--color-focus` |
| Disabled | 50 %, not-allowed, label stays 4.5:1 |
| Error | 2 px `--color-danger` border, `alert` icon, message below in `--color-danger` (`aria-describedby`, `aria-invalid`) |
| Success | `check` icon plus text, only when it helps |
| Loading | trailing 20 px spinner, `aria-busy` |
| Password | trailing 44 x 44 Show/hide button (`eye` / `eye-off`, `aria-pressed`, name "Show password") |

**Combobox (My bar "Add an ingredient")**: text input (`role="combobox" aria-expanded aria-controls aria-autocomplete="list" aria-activedescendant`) with a trailing **Add** button (44 px; Enter also adds).
* Listbox: solid `--color-surface-raised`, `--radius-m`, `--glass-shadow`, 1 px `--color-border-strong`, max height 16rem, scrolls inside; options min 44 high, `--text-body`, matched letters semibold (not colour). Opens below the field, flips above when the keyboard covers it.
* Active option (arrow keys / hover): `--color-surface` fill plus a 3 px `--color-accent` bar on the left edge; selected/added option shows `check`. Focus stays in the input (activedescendant).
* Under the field, mapping line "Added as Gin" (`bar.mapped`): `check` icon + `--text-footnote` text in `--color-text`, a polite status.
* "No match" row: `info` icon + "We don't know ..." and, when there is a closest match, an option "Did you mean Triple sec?".
* Duplicate: polite text with `info` icon (no danger colour).
* Offline: same list from cache; if none, no listbox and a footnote.
* Fallback/forced colours: options have bottom hairlines in `--color-border`; the active option also gets `outline: 2px solid var(--color-focus)` inset.

### 4.7 Drink card: compact (Favourites, Home favourites) and full (Home picks, Results)
Both: solid `--color-surface`, `--radius-l`, 1 px `--color-border` (+ transparent border for forced colours), name in `--font-display` on the solid surface (never on a photo), alt = drink name. The name link stretches over the card (`::after` inset 0) and the card shows one focus ring; the heart, Remove and disclosure buttons sit above it (`position: relative; z-index: 1`).

**Full card** (reading order):
1. Photo 4:3, `--radius-l` top corners. **Heart button** (Favourite) bottom-right of the photo: icon-only **clear glass over `--glass-dim`**, 44 px, `heart` / `heart-fill`, `aria-pressed`, name "Save {name} to favourites" / "Remove ...".
2. Kicker (caps): "CAN MAKE NOW" with `check` (aqua text is not used; text `--color-text`, icon aqua) or "MISSING 2" with `minus-circle`. Hidden when My bar is empty.
3. Name `--text-title3`.
4. "You have 3 of 4" and "Missing: Triple sec" (icon + text); with an empty bar: "Needs: ..." list.
5. Row: score badge (4.9) and alcohol label (4.10); the label wraps below the badge on narrow cards.
6. **"Why it's here"** disclosure: a 44 px text button with `chevron-down` (rotates 180 deg, instant under reduced motion), `aria-expanded`, `aria-controls`; collapsed by default; expands into a list of at most 3 reasons, each with a `check` icon (condition true), text in `--text-subhead` and `--color-text`. Disclosure button uses `--color-link` (card is a solid surface).
7. Optional "Try a mocktail version" link (underlined, solid surface).
| State | Spec |
|---|---|
| Default | As above |
| Hover | Surface to raised, photo `scale(1.02)` clipped by the card (150 ms; dropped under reduced motion) |
| Pressed | Card `scale(0.985)` |
| Focus-visible | Ring on the whole card |
| Loading | Skeleton: raised blocks, 1.2 s shimmer (`--dur-shimmer`; static when 0) |
| Photo failed | Raised tile with a `glass` icon and the drink name; card stays usable |
| Favourited | `heart-fill` (shape change, not just colour) |

**Compact card** (Favourites list, Home favourites): one row, `--space-3` padding. Left: 72 x 72 thumbnail (`--radius-m`, alt = name). Middle: name (`--text-headline`, display font, 2 lines max, never truncating the alcohol label), alcohol label below it, small score ring (40 px, 4.9) when the bar is not empty. Right: **Remove from favourites** as a visible 44 px icon button (`x`, name "Remove {name} from favourites"; no swipe-only, WCAG 2.5.7). No "Why" disclosure (open the drink for that). At 200 % zoom the thumbnail drops above the text (flex-wrap).
Favourites screen: filter = segmented control (4.4) above the list; Export and Import are secondary buttons in the footer area of the list; "Removed {name}. Undo" is a toast with action (4.14).

### 4.8 Ingredient chip (confirm screen, recipe)
Pill, 44 px high, `--text-subhead`. State by icon and text, not colour.
| Kind | Look | Icon / text |
|---|---|---|
| Have | `--color-surface-raised`, 1.5 px `--color-accent-2` border | `check`, hidden text "You have" |
| Missing | transparent, 1.5 px **dashed** `--color-warn` border | `minus-circle`, hidden text "Missing" |
| Optional | transparent, 1 px **dotted** `--color-text-muted` border | visible "optional" (`--text-footnote`) |
| Editable | trailing remove button, own 44 px target, `aria-label="Remove Gin"` | `x` |
| Selected (filter) | filled `--color-accent-2`, `--color-on-accent-2` text | `aria-pressed="true"` plus `check` |
| Loading | skeleton pill | |
Pressed scale .97; focus ring; read-only has no remove button. Floating chips over a photo sit in a regular-glass bar, text still `--color-text`.

### 4.9 Score badge (fixed scale 0 to 100, D8)
A 44 px ring around the number (40 px in the compact card). The ring is an **inline SVG**: a track circle (`--color-surface-raised`, 4 px) and a value circle (`stroke-linecap: round`, 4 px) using `pathLength="100"` and `stroke-dasharray="{score} 100"` as an SVG attribute (no inline style, CSP safe), rotated -90 deg by an attribute `transform`. Inside, the number in `--text-subhead` bold, tabular numerals, `--color-text`, `aria-hidden="true"`.
Band classes set only `stroke`:
| Score | Band | Ring colour | Hidden text (the only thing read) |
|---|---|---|---|
| 80 to 100 | Great | `--color-success` | "Score 86 out of 100, great match" |
| 40 to 79 | Good | `--color-warn` | "Score 55 out of 100, good match" |
| 0 to 39 | Partial | `--color-text-muted` | "Score 22 out of 100, partial match" |
The score is `round(raw / 121 x 100)` clamped, so the same drink has the same score in every list (D8). Visually hidden text is a `visually-hidden` span (`.visually-hidden`), the number is not read twice. Wren's `card.score` string is "Score {n} out of 100": use it as the hidden text base and append ", great match / good match / partial match" (Wren to add `card.score.band.*`). Ring colours are at least 3:1 on surface and raised (tested). No score (empty My bar): no badge at all, the link "Add your bar to see your score" shows instead. Loading: skeleton circle. Not interactive. Forced colours: the stroke maps to a system colour, the number remains.

### 4.10 Alcohol label
Always visible on every drink card and recipe. Pill, **`--text-footnote` (13 px)**, semibold, uppercase **by CSS only** with `--tracking-caps`, 1 px `--color-border-strong` border, `--color-text`, leading 16 px icon(s). The strings are Lou's (HTML text in normal case, CSS makes caps):
| Kind | Text | Icon |
|---|---|---|
| Alcoholic (also used when `strAlcoholic` is unknown: safe side, decided) | Alcoholic | `glass` |
| Non-alcoholic | Non-alcoholic | `leaf` |
| Optional alcohol | Alcohol optional | `leaf` then `glass` |
There is no "unknown / check label" variant. Never colour-coded, never truncated (the row wraps), not interactive, `min-height` 28 (non-interactive, exempt from 44).

### 4.11 Sheet (and the welcome / age card)
Thick glass, `--radius-l` on the top corners, grabber 36x5 `--color-text-muted`, max height 85 dvh, safe-area bottom padding, scrim `var(--scrim)`. Title `--text-title3` semibold, close/Cancel 44 px (tap alternative to swipe-down, WCAG 2.5.7). Links are allowed in a sheet (thick glass is tested).
| State | Spec |
|---|---|
| Opening | Slide up 300 ms `--ease-spring`. **Reduced motion: instant** (durations are 0; no fade) |
| Open | Focus on the title, trapped, `<dialog>` modal, page `inert` |
| Dragging | Follows the finger, rubber-band at the top, dismiss past 30 % or 600 px/s |
| Loading | Skeleton rows |
| Error | Inline status row (4.13) at the top, content kept |
| Closing | Reverse; focus returns to the opener |
| Fallback | Opaque `--color-surface` with a 1 px border-strong |

**Welcome / age card (first launch):** a centred modal card (not a bottom sheet), thick glass over the scrim on Home, max width 22rem, `--radius-l`, padding `--space-6`, safe-area aware. Order: 32 px `glass` icon in a coral ring (aria-hidden), title "Welcome to Pocket Bartender" in `--font-display` `--text-title2` (focus target, `tabindex="-1"`), gold hairline `--deco-rule`, body in `--text-body` `--color-text`, one full-width primary **Continue** (the only button; no close, no scrim dismiss, Escape ignored per Wren). Appears with a 220 ms fade (instant under reduced motion). Fallback: solid surface. Reopened from Settings with the same card.

### 4.12 Chat (Agent Console): bubble, tool line, composer, proposal card
Chat sits on the page background; tab bar is hidden here, so the composer owns the bottom edge.
**Bubble** (solid, never glass): max width 85 %, `--radius-l` with a 6 px tail corner, `--text-body`, `overflow-wrap: anywhere`, code in a raised `pre` with horizontal scroll inside.
| Variant | Look |
|---|---|
| User | Right, `--color-accent` bg, `--color-on-accent` text |
| Agent | Left, `--color-surface-raised`, `--color-text`, visible agent name (caps label) |
| Streaming | Agent look plus a block caret (static under reduced motion), `aria-busy`, polite live region in chunks, visible Stop |
| Error | Agent look, 2 px danger left border, `alert` icon, sentence, Retry button |
| Declined | Agent look, quiet `info` line "The agent declined this request." |
| Sending | User look at 70 % opacity plus "Sending..." |

**Tool line:** not a bubble. One row aligned with the agent column, `--text-footnote`, `--color-text-muted`, 4 px vertical padding: icon (`file` for reading a file, `cog` for other tools; `spinner` while running, `check` when done) + text such as "Reading src/lib/match.ts..." (path in `ui-monospace`). Muted text stays 4.5:1 on the page background (tested). Meaning is the words and icon, never colour.

**Composer:** a regular-glass bar pinned to the bottom (`bottom: env(safe-area-inset-bottom)`, rises above the on-screen keyboard via `dvh`/visual viewport), `--radius-l`, padding `--space-2`. Inside: a **solid** `--color-surface-raised` auto-growing textarea (min 48, max 6 lines = `--composer-max`, 9rem, then scrolls), 1 px border-strong, 16 px font, label "Message {name}" (visually hidden label is acceptable here because the placeholder shows the agent name; keep `aria-label`). Trailing 44 px circular **Send** (`send` icon, coral) which becomes **Stop** (`stop` icon, secondary look, name "Stop") while streaming. Counter `--text-footnote` appears only near the limit (`--color-danger` plus text "too long" when over, Send disabled with reason). Offline: textarea disabled with reason text, draft kept.
| State | Spec |
|---|---|
| Empty | Send disabled (50 %), reason is the empty field |
| Typing | Send enabled |
| Streaming | Stop shown, textarea still editable (draft for next turn) |
| Budget used | Everything disabled, explanation text above the bar |
| Focus | 3 px ring on the textarea |

**Proposal card (in chat):** solid `--color-surface-raised`, `--radius-m`, 1 px border-strong, padding `--space-4`, aligned to the agent column, full width. Contents: `file` icon + "Proposal" caps label, summary in `--text-headline`, a line "3 files, 24 lines added, 6 removed" (`--text-footnote`), status chip (4.16), then **Review changes** secondary button (44, full width on phone, `chevron-back` flipped is not used; no trailing icon).

### 4.13 Inline status cards (empty, error, rate-limited, offline, not configured, budget, checking)
One component, solid `--color-surface`, `--radius-l`, 1 px `--color-border`, padding `--space-5`, centred or left. Order: icon 24 (aria-hidden) + heading (`h2`, `--text-title3`, focus target when it replaces content) + body (`--text-body`) + actions (primary and/or secondary buttons, 44). Region has `role="status"` (errors `role="alert"`). Never shows codes.
| Variant | Icon | Extra |
|---|---|---|
| Empty (teaching) | `glass` | Faint `--deco-sunburst` behind; starter buttons |
| Error (try again) | `alert` | 3 px `--color-danger` left border, **Try again** button |
| Rate limited | `clock` | Countdown text only when the server sends Retry-After, announced every 15 s; button disabled until zero with reason |
| Offline, nothing cached | `cloud-off` | Two actions |
| Not configured (Agents) | `cog` | No button, text says what the owner must do |
| Budget used | `info` | No button |
| Checking access | `spinner` | Skeleton lines |
| Not allowed (403) | `info` | Back to Home only |
Reduced motion: spinner static. Forced colours: border via transparent border.

### 4.14 Offline banner
Slim solid bar **directly under the header** (sticky at `top: var(--header-height)`), `--color-surface-raised`, bottom 1 px `--color-border-strong`, min-height 36, padding `--space-2` `--space-4`, `cloud-off` icon 16 + "You're offline. Saved drinks, your bar and favourites still work." in `--text-footnote` `--color-text` (wraps to two lines on 320 px; height grows). `role="status"` (polite), not dismissible, appears and disappears with the connection (instant under reduced motion, otherwise 150 ms fade). While shown, `--banner-clearance` is added to `scroll-padding-top`. Not on landing pages. Fallback: already solid.

### 4.15 Toasts and the glass-action pattern
Regular glass, `--radius-m`, above the tab bar at `bottom: calc(var(--tabbar-height) + var(--space-5) + env(safe-area-inset-bottom))` (on pages without the tab bar: `calc(var(--space-5) + env(safe-area-inset-bottom))`, above the composer or action bar when present). One at a time. Text `--color-text` (4.5:1 over white and black behind the glass, tested).
| Kind | Look | Role |
|---|---|---|
| Info | `info` icon + text | `status` |
| Success | `check` icon (aqua) + text | `status` |
| Warning | `alert` icon (warn) + text | `status` |
| Error | `alert` icon + text, 2 px `--color-danger` left border | `alert` |
**Timing:**
* **No action:** auto-dismiss after **8 s** (info, success, warning). **Paused** while the pointer hovers, while focus is inside, and while a finger is down (`pointerdown` to `pointerup`/`pointercancel`); the full remaining time resumes afterwards. Errors without action stay until dismissed.
* **With an action:** stays until the person acts or dismisses it. **Undo** stays at least **15 s** (pauses the same way), then may expire. "Update available. Reload" stays until acted on or dismissed.
* A close button (`x`, 44 px) is on every toast with an action and on every error.
**Action** (Undo, Reload, Try again): a 44 px button at the right, label in **`--color-text`**, semibold, **always underlined**, with a leading 16 px icon (`undo`, `refresh`). **Not `--color-link`** (not allowed on glass).
Motion: slide 12 px up and fade 220 ms; **reduced motion: appears and disappears instantly**. Scroll padding: while a toast is shown, `--toast-clearance` is added to `scroll-padding-bottom`. Persistent banners (update available can be a toast with Reload; offline is 4.14) use solid surfaces.

### 4.16 Status chip (proposal and job states)
Pill, `--text-footnote` semibold, `--color-text` on `--color-surface-raised`, 1 px `--color-border-strong`, leading 16 px icon coloured by status (icon at least 3:1 on raised, tested), min height 28 (non-interactive). The word is always shown.
| Status | Icon | Icon colour |
|---|---|---|
| Pending | `clock` | `--color-warn` |
| Approving | `spinner` | `--color-accent` |
| Committed | `check` | `--color-success` |
| Rejected | `x` | `--color-text-muted` |
| Conflict | `alert` | `--color-warn` |
| Failed | `alert` | `--color-danger` |

### 4.17 Agent card (Agents list, `/console`)
Solid `--color-surface`, `--radius-l`, 1 px `--color-border`, padding `--space-5`; one column on phones, two on wide screens (grid, `minmax(18rem, 1fr)`).
Order: agent **name** (the one link, stretched over the card, `--font-display` `--text-title3`), role line (`--text-subhead`, `--color-text-muted`, 3 lines then clip with Show more); **Model** row: caps label "Model" + value in `ui-monospace` `--text-footnote` (value from the agent file, never hard-coded); **Personality**: 2-line clamp plus a **Show more** button (44, text button with `chevron-down`, `aria-expanded`); **Knowledge** disclosure button ("Knowledge: 6 notes, 3 examples", `chevron-down`, `aria-expanded`) listing titles only; skills count as `--text-footnote` text.
Focus order: name link, Show more, Knowledge toggle. Buttons sit above the stretched link (`z-index: 1`). Hover: raised surface; pressed scale .985; focus ring on the card for the link and on each button for buttons. Loading: skeleton card. No knowledge folder: text "No knowledge folder yet." (no button).

### 4.18 Proposal screen (`/console/proposals/:id`)
Tab bar hidden. Page order:
1. Header (Back to chat). Title "Proposed changes", status chip (4.16), agent name and created time (`--text-footnote`, muted).
2. Summary paragraph from the agent (`--text-body`) and "Based on main at {sha}" (`ui-monospace`).
3. **File rows** (a list inside one solid card): each row min 56 high, hairline between rows. Left: action icon + word in text (`plus` Create, `edit` Update, `trash` Delete). Middle: path in `ui-monospace` `--text-footnote`, `overflow-wrap: anywhere`. Right: counts as text "+12 -3" with hidden text "12 lines added, 3 removed" (the `+`/`-` are text, colour is reinforcement). The row is a 44 px button that scrolls to that file's diff.
4. **Checks list**: one row per check, `check` icon + words ("All paths are allowed", "No secrets found"). A failed check is a **blocker**: `alert` icon, 3 px `--color-danger` left border, plain-words reason, and the row gets `role="alert"` once.
5. **Diff** (4.19) per file.
6. **Approve / Reject bar**: regular-glass bar fixed to the bottom (`--actionbar-height`, safe-area aware, 2 buttons side by side, stacking at 200 %): **Approve** primary (coral) and **Reject** secondary. When blocked, Approve is disabled and the reason is visible text inside the bar (`--text-footnote`, `--color-text`, `alert` icon) linked by `aria-describedby`. After a decision the bar is replaced by the outcome card (4.13 pattern: `check` Published / `alert` ...).
| State | Spec |
|---|---|
| Pending | As above |
| Approving | Approve shows "Publishing..." with spinner, disabled, `aria-busy`; Reject disabled |
| Committed / Rejected / Conflict / Failed | Chip updated, bar replaced by outcome card with its actions |
| Offline | Approve and Reject disabled with reason |
| Loading | Skeleton rows |
| Not found | Status card, Back to agents |
Reject opens a sheet (4.11) with an optional reason field (4.6), Cancel and Reject.

### 4.19 Diff view
Monospace (`ui-monospace, "SF Mono", Menlo, monospace`), `--text-footnote`, on `--color-surface`, horizontal scroll **inside** the block, a line-number gutter. Each row: gutter, marker column, text. Meaning is never colour alone.
| Row | Marker (always rendered, text) | Background | Extra |
|---|---|---|---|
| Added | `+` in `--color-diff-add`, bold | `--color-diff-add-bg` | visually hidden "added line" before the text |
| Removed | `-` in `--color-diff-del`, bold | `--color-diff-del-bg` | visually hidden "removed line"; not struck through |
| Context | blank | none | |
| Hunk header | `@@ ... @@` `--color-text-muted` | `--color-surface-raised` | sticky within the file |
| File header | path `--color-text` semibold plus word created / changed / removed | raised | |
| Collapsed | "Show all {n} lines" button (44) | | |
| Focus | Scroll container `tabindex="0"`, `role="region"`, label "Changes in {path}", focus ring | | |
| Blocked file | Danger left border, `alert` icon, "Not allowed to change this file" | | |
| Empty | "No changes in this file" | | |
Forced colours: row tints disappear; the `+`/`-` markers and words remain (that is why they are text).

### 4.20 Footer link row
At the end of every page's content, above the tab bar's safe area, on the page background (it may sit over the aqua glow of the atmosphere; contrast tested for link, aqua link, text and muted over both glows). Order: **How it works · Resources · Install app** (Install hidden when installed). `--text-footnote`, centred, wraps, each link 44 px high (`min-height`, `display: inline-flex; align-items: center; padding-inline: var(--space-3)`), `--color-link`, **always underlined**, separators are the gap plus a `·` that is `aria-hidden`. `<nav aria-label="Help and information">`. Hover: text colour `--color-text`. Pressed: opacity .7 is not allowed (contrast); use scale .97. Focus ring. Outbound links carry the `external-link` icon.

### 4.21 Snap hero (Snap tab)
One stepped-corner hero per screen. A non-focusable wrapper with `clip-path: var(--clip-deco)` holds a solid `--color-surface` card with the faint `--deco-sunburst` behind the content, `--space-6` padding. Because `clip-path` clips outlines, **no focusable element touches the clipped edge**: buttons sit at least 16 px inside, or the wrapper is inset.
Content: `camera` icon (32, `--color-accent`, aria-hidden), headline "Snap my bar" in `--font-display` `--text-title2`, one-line explanation, then the **Snap my bar** primary button (coral, `camera` icon, full width, 56 high; it is the one primary), then **Type ingredients instead** (secondary, full width, 44, always visible), then the privacy line "Your photo is read once and not saved." (`--text-footnote`, muted, `info` icon).
| State | Spec |
|---|---|
| Default | As above |
| Pressed | Primary scale .97 |
| Signed out | Same look; the tap opens the sheet |
| No camera (file picker only) | Label becomes "Choose a photo" |
| Offline | Primary and Choose disabled, reason text under them (`cloud-off`), Type and Use My bar enabled |
| Photo reading paused (budget) | Primary disabled, reason text |
| Loading (picker open) | Primary shows spinner, `aria-busy` |

### 4.22 Analysing state
Replaces the hero in place (same page, focus moves to the status text). Solid card: a 96 x 96 thumbnail of the photo (`--radius-m`, `object-fit: cover`, alt "Your photo"), a slow shimmer band sweeping over it (`--dur-shimmer`, static when reduced), status line "Looking at your bar..." with a 20 px spinner in `--text-headline` (`aria-live="polite"`, announced once; the spinner is aria-hidden), the privacy note, and a **Cancel** secondary button (44). `aria-busy="true"` on the card. Failure replaces the card with a status card (4.13) that keeps the thumbnail (rate limited, failed).

### 4.23 Icons
`src/assets/icons.svg`, 24 grid, 1.75 stroke, round caps, `currentColor`. Sizes `--icon-s` 16, `--icon-m` 20, `--icon-l` 24 via a class (no inline style). **All icons are decorative: the `<svg>` has `aria-hidden="true" focusable="false"`**; the button or text carries the name. In an icon-only button the name is `aria-label` on the button.
| Need | Symbol |
|---|---|
| Help | `icon-help` |
| Favourite outline / filled | `icon-heart` / `icon-heart-fill` |
| Have, selected, done | `icon-check` |
| Missing | `icon-minus-circle` |
| Remove, close, rejected | `icon-x` |
| Info | `icon-info` |
| Warning, error, blocker | `icon-alert` |
| Opens in browser | `icon-external-link` |
| Alcoholic / non-alcoholic / alcohol optional | `icon-glass` / `icon-leaf` / leaf + glass |
| Snap | `icon-camera` |
| Back | `icon-chevron-back` (flip is not needed; disclosure uses `icon-chevron-down`) |
| Delete | `icon-trash` |
| Loading | `icon-spinner` (rotate with `--dur-spin`) |
| Show / hide password | `icon-eye` / `icon-eye-off` |
| Offline | `icon-cloud-off` |
| Install help (iOS Share step) | `icon-share` |
| Add | `icon-plus` |
| Settings | `icon-cog` |
| Tabs | `icon-home`, `icon-camera`, `icon-bottle`, `icon-heart`, `icon-cog` |
| Chat, proposals | `icon-send`, `icon-stop`, `icon-file`, `icon-clock`, `icon-edit` |
| Toast actions | `icon-undo`, `icon-refresh` |
| Google | Not in the sprite. Use Google's official asset `src/auth/google-g.png` as `<img>`, 20 px, `alt=""`, never recoloured (verified per Google's guidelines by Juno, 2026-11-29) |
Usage: `<svg class="icon" aria-hidden="true" focusable="false"><use href="/assets/icons.svg#icon-help"/></svg>`. The sprite file must be in the service-worker precache (offline). If Kit prefers, paste the sprite inline once and use `href="#icon-help"`; both work under CSP `'self'`.

## 5. Motion
`--dur-fast` 150 ms (press), `--dur-base` 220 ms (hover, toast, fade), `--dur-slow` 300 ms (sheet), `--dur-spin` 900 ms, `--dur-shimmer` 1200 ms. Springs only for press and sheet; `--ease-out` for the rest.
**Reduced motion: instant swap.** The tokens set every duration to 0, so transitions and animations resolve at once with no fade, slide, zoom or spring (this matches the tokens, which supersede the old "fade 150 ms" line). Also remove: card photo zoom, parallax, caret blink, skeleton shimmer (flat block), chevron rotation, thumb slide. The spinner keeps a static arc. Do not rely on motion to convey a state change (a new status line, check icon or word always appears).

## 6. Hand-off notes for implementation
* Use tokens only; no raw colours (the Google button and Google's official "G" asset are the only brand exceptions; `--glass-clear-fg: #fff` is the one allowed raw white). New tokens this round: `--glass-clear-fg` (icon colour on clear glass, white over the dim layer; `var(--color-text)` in the opaque fallbacks, `CanvasText` in forced colours; Kit uses it for every icon-only clear-glass control), `--color-border-strong`, `--scrim`, `--google-bg/-fg/-border`, `--icon-s/-m/-l`, `--tabbar-label-size`, `--scroll-pad-top`, `--scroll-pad-bottom`, `--toast-clearance`, `--banner-clearance`, `--actionbar-height`, `--dur-spin`, `--dur-shimmer`, and the `forced-colors` mapping block.
* `app.css` changes for Kit: `html { scroll-padding-top: var(--scroll-pad-top); scroll-padding-bottom: calc(var(--scroll-pad-bottom) + env(safe-area-inset-bottom)) }`; `.tabbar a` `font-size: var(--tabbar-label-size)` and the 320 px rules in 4.2; `.toast` per 4.15 (the old `.toast` is a persistent banner look; keep it for "Update available" if desired but follow the action rule); inputs and outlines move from `--color-border` to `--color-border-strong`; `.badge` is replaced by 4.10 and 4.16.
* Theme: default follows the OS; Settings sets `data-theme="light|dark"` on `<html>` (removed for "System"). Both manual blocks now carry atmosphere and sunburst too (before, a forced theme kept the other theme's gradient).
* **Forced colours (`@media (forced-colors: active)`), component rules for Kit.** Tokens already map to system colours; these rules cover what tokens cannot:
  * Hero (Home pick, recipe photo header): any text over the photo moves onto a `Canvas` panel with a 1 px `CanvasText` border; the sunburst and gradients are gone, so no meaning may live in them.
  * Drink card: `border: 1px solid CanvasText` (the transparent border becomes visible), no shadow; the focus ring is `outline: 3px solid Highlight`.
  * Tab bar: `Canvas` background, `border-top: 1px solid CanvasText`; the selected tab is shown by `Highlight` text plus a 2 px `Highlight` top bar (not by tint or pill fill) and keeps `aria-current="page"`; labels stay `CanvasText`.
  * Focus ring: `outline: 3px solid Highlight; outline-offset: 2px` everywhere (never `box-shadow`); progress rings and the spinner use `stroke: CanvasText` with the active arc in `Highlight`.
  * Switch: track `border: 1px solid CanvasText`, thumb `forced-color-adjust: none; background: CanvasText` (on) / `Canvas` with a `CanvasText` border (off), so on and off differ by thumb position and the check, not colour.
  * Icon-only clear-glass buttons: `--glass-clear-fg` is `CanvasText` on a `Canvas` fill with a 1 px `CanvasText` border.
* Do not use `--color-link` on regular or clear glass. Links live on solid surfaces, thick glass and the footer row.

## 7. `src/auth/auth.css` changes for Juno (J1 to J9)
Juno applies these in Round B. Names refer to the current file. Tokens only; no inline styles.
* **J1 Inputs:** `.auth-input { border: 1px solid var(--color-border-strong); min-height: 48px; }` (was `--color-border`, 1.5:1 outline). Hover `border-color: var(--color-text-muted)`. `.auth-input[aria-invalid="true"] { border: 2px solid var(--color-danger); }`.
* **J2 Focus:** `.auth-input:focus-visible { outline: 3px solid var(--color-focus); outline-offset: 2px; border-color: var(--color-focus); }`; keep the same ring on `.auth-link-btn` and `.auth-wide` (already there).
* **J3 Links:** `.auth-link-btn { color: var(--color-link); text-decoration: underline; text-underline-offset: 0.15em; }` (sheet is thick glass, link colour is allowed and tested). Hover: `color: var(--color-text)`.
* **J4 Google button:** add `.auth-google { display: inline-flex; align-items: center; justify-content: center; gap: var(--space-3); width: 100%; min-height: var(--target-min); padding: 0 var(--space-5); font: inherit; font-weight: var(--weight-semibold); color: var(--google-fg); background: var(--google-bg); border: 1px solid var(--google-border); border-radius: var(--radius-pill); cursor: pointer; }` with a leading `<img class="icon-google" src="/src/auth/google-g.png" alt="" width="20" height="20">` (Google's official asset, 20 px, never recoloured; `.icon-google { width: 20px; height: 20px; }`), label "Continue with Google", first control in the sheet. Pressed `transform: scale(0.97)`; focus ring as J2; `@media (hover: hover) { .auth-google:hover { filter: brightness(.97); } }`.
* **J5 Divider:** keep `.auth-divider` as is (the lines are decorative, so `--color-border` stays); the "or" stays `--color-text-muted` (4.5:1 on thick glass, tested).
* **J6 Field errors:** `.auth-field-error { display: flex; gap: var(--space-2); align-items: flex-start; }` with a leading `icon-alert` (16 px, aria-hidden) so the error is never colour alone; keep `aria-describedby`.
* **J7 Status:** `.auth-status.is-error { display: flex; gap: var(--space-2); padding: var(--space-3); border-left: 3px solid var(--color-danger); background: var(--color-surface-raised); color: var(--color-text); border-radius: var(--radius-s); }` with `icon-alert`; add `.auth-status.is-ok` with `border-left-color: var(--color-success)` and `icon-check`. Text is `--color-text` (the colour is the border and icon only).
* **J8 Spinner:** `animation: auth-spin var(--dur-spin) linear infinite;` and delete the `prefers-reduced-motion` special case (the token is 0 there, a static arc remains: `border-top-color` stays `--color-accent`). Text "Signing you in..." stays next to it.
* **J9 Password toggle:** replace the text `.auth-toggle` with a 44 x 44 icon button inside `.auth-input-wrap { position: relative; }` at the trailing edge, `eye` / `eye-off`, `aria-pressed`, name "Show password"; the input gets `padding-inline-end: 48px`. Forced colours: `.auth-input`, `.auth-google` and the toggle keep their 1 px borders (`border: 1px solid transparent` where the real border is a shadow).
