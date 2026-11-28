# Visual spec: classy Miami, Liquid Glass

Owner: Sable. Tokens: `src/styles/tokens.css` (single source). Contrast results: `docs/design/contrast.md`. Flows and copy: Wren. Build: `mobile-pwa-expert`.

## 1. Look in one paragraph
Deep-ocean navy at night, a sunset coral/peach accent for the one main action per screen, aqua as the optional "you have it" second accent, and thin gold Art Deco hairlines. Drink photos are the hero. Glass floats only on controls and navigation. Content (recipes, lists, chat text, diffs) sits on solid surfaces. Light mode is warm sand and white with deeper coral and teal. System fonts only (CSP is `'self'`).

Rules of restraint:
* Coral is for the primary action and the active tab. Aqua is for "have / ready" states. Never both in one control.
* Art Deco appears in three places only: a gold hairline (`--deco-rule`) under the page title and above the tab bar region, one stepped-corner hero (`--clip-deco`, the Snap card or the top recipe), and a faint sunburst (`--deco-sunburst`) behind the empty state. No other ornament.
* Display type (`--font-display`, system serif) for drink names and large titles; everything else `--font-sans`. Small caps labels use `text-transform: uppercase; letter-spacing: var(--tracking-caps); font-size: var(--text-caption2)` (not for sentences).
* Page background: `background: var(--color-bg) var(--bg-atmosphere)` on `body` (asks Kit, see hand-off). It is `none` under Reduce Transparency and More Contrast.

## 2. Materials
| Level | Tokens | Use | Never |
|---|---|---|---|
| Regular glass | `--glass-regular-bg/-filter`, `--glass-edge`, `--glass-border`, `--glass-shadow` | Header, tab bar, toasts, chip bar, Snap button | Body text, recipe, list rows |
| Thick glass | `--glass-thick-bg/-filter` | Sheets, menus, anything with paragraphs | Cards in the content layer |
| Clear glass | `--glass-clear-bg/-filter` over `--glass-dim` | Icon-only buttons on drink photos (back, favourite, close) | Text labels |
| Solid | `--color-surface`, `--color-surface-raised` | Cards, chat bubbles, diff, inputs | |

Glass recipe: `background: var(--glass-regular-bg); backdrop-filter: var(--glass-regular-filter); -webkit-backdrop-filter: same; box-shadow: var(--glass-edge), var(--glass-border), var(--glass-shadow)`.
Fallbacks (all in tokens): no `backdrop-filter`, `prefers-reduced-transparency: reduce` and `prefers-contrast: more` turn glass into `--color-surface`, drop the dim layer, remove the atmosphere, and More Contrast adds a 2 px `--color-text` border. Verified in `contrast.md`.

## 3. Shared state rules
Every interactive element: min 44x44 (`--target-min`).
| State | Treatment |
|---|---|
| Default | As specified per component |
| Hover (pointer only) | Surface steps up one level (`--color-surface` to `--color-surface-raised`); accent buttons get `filter: brightness(1.06)` |
| Pressed | `transform: scale(0.97)`, `--dur-fast`, `--ease-spring` |
| Focus-visible | `outline: 3px solid var(--color-focus); outline-offset: 2px`, never clipped, never hidden under the tab bar (`scroll-padding-bottom`) |
| Disabled | `opacity: .5` is not enough alone: also `cursor: not-allowed`, no hover/press, and the reason is in text nearby or `aria-describedby`. Disabled text is exempt from 4.5:1 but keep it at least 3:1 (`--color-text-muted`) |
| Loading | Label stays, a 16 px spinner (or three dots) replaces the icon, `aria-busy="true"`, control not removed. Reduced motion: dots fade, no rotation |
| Error | `--color-danger` text plus an icon and a sentence; border `2px solid var(--color-danger)`; never colour alone |

## 4. Components

### 4.1 Drink card (results, favourites)
Solid card, `--color-surface`, `--radius-l`, 1 px `--color-border`. Photo on top (aspect 4:3, `alt` = drink name), name in `--font-display` `--text-title3` below it on the solid surface (never on the photo), then ingredient summary, score badge and alcohol label in one row. Favourite button is clear glass on the photo, top-right, over `--glass-dim`.
| State | Spec |
|---|---|
| Default | As above |
| Hover | Surface to raised, photo `scale(1.02)` clipped by the card (150 ms) |
| Pressed | Card `scale(0.985)` |
| Focus-visible | Focus ring on the whole card (the name link stretches over it) |
| Loading | Skeleton: raised-surface blocks, a slow 1.2 s shimmer (static under reduced motion) |
| Can make now | Aqua kicker "CAN MAKE NOW" with a check icon, above the name |
| Missing items | Kicker "MISSING 2" with a minus icon (aqua is not used) |
| Photo failed | Raised surface with a glass icon and the drink name; card stays usable |
| Favourited | Heart filled (icon change, not just colour), `aria-pressed="true"` |

### 4.2 Ingredient chip (confirm screen, recipe)
Pill, 44 px high (target), `--font-sans` `--text-subhead`. The state is told by icon and text prefix for assistive tech, not colour.
| Kind | Look | Icon / text |
|---|---|---|
| Have | `--color-surface-raised`, 1.5 px `--color-accent-2` border, text `--color-text` | Check icon, hidden text "You have" |
| Missing | transparent, 1.5 px **dashed** `--color-warn` border, text `--color-text` | Minus-circle icon, hidden text "Missing" |
| Optional | transparent, 1 px **dotted** `--color-text-muted` border, text `--color-text-muted` | "optional" in the visible label, `--text-footnote` |
| Pressed | scale .97 | |
| Focus-visible | focus ring | |
| Editable (confirm screen) | trailing remove button, own 44 px target, `aria-label="Remove Gin"` | X icon |
| Disabled / read-only | no remove button, no hover | |
| Selected (filter) | filled `--color-accent-2` with `--color-on-accent-2` text | `aria-pressed="true"` plus check icon |
| Loading (photo being read) | skeleton pill | |
Chips on the photo-confirm screen sit in a regular-glass bar only if they float over the photo; elsewhere solid.

### 4.3 Score badge (0 to 100)
Circular 44 px ring plus number, `--text-subhead` bold, tabular numerals (`font-variant-numeric: tabular-nums`). The ring is drawn with `conic-gradient` to the percentage on a `--color-surface-raised` track; the number is always shown, plus a word for assistive tech.
| Band | Ring colour | Word (visible at >= 12rem width, always in `aria-label`) |
|---|---|---|
| 80 to 100 | `--color-success` | Great match |
| 50 to 79 | `--color-warn` | Good match |
| 0 to 49 | `--color-text-muted` | Partial match |
Text colour is always `--color-text`; ring colours are >= 3:1 on the surface (UI part). Unknown score: "—" with `aria-label="No score"`, empty track. Loading: skeleton circle. The badge is not interactive (no hover/press); the "Why this score" reasons open from the card (Lou's reasons, no weather).

### 4.4 Alcohol label
Always visible on every drink card and recipe. Small pill, `--text-caption2`, uppercase with `--tracking-caps`, 1 px `--color-text-muted` border, `--color-text` text, leading icon.
| Kind | Text | Icon |
|---|---|---|
| Alcoholic | ALCOHOLIC | Glass icon |
| Non-alcoholic | NON-ALCOHOLIC | Leaf icon |
| Optional alcohol | MOCKTAIL OPTION | Leaf + glass |
| Unknown | CHECK LABEL | Info icon |
Never colour-coded alone and never hidden by truncation (card layout wraps it below). Not interactive.

### 4.5 Sheet
Thick glass, `--radius-l` on the top corners, grabber 36x5 `--color-text-muted`, max height 85 dvh, safe-area bottom padding, scrim `rgb(0 0 0 / .45)` behind. Title in `--text-title3` semibold, close button 44 px at top-right (tap alternative to swipe-down, WCAG 2.5.7). Content scrolls inside; text is on the thick glass, which passes 4.5:1 on any photo (see contrast).
| State | Spec |
|---|---|
| Opening | Slide up 300 ms `--ease-spring`; reduced motion: fade 150 ms |
| Open | Focus moves to the title, focus trapped, `role="dialog" aria-modal="true"`, page behind `inert` |
| Dragging | Follows the finger, rubber-band at the top, dismiss past 30 % or 600 px/s |
| Loading | Skeleton rows under the title |
| Error | Inline error row (see 4.8) at the top, content kept |
| Closing | Reverse of opening; focus returns to the opener |
| Fallback | Opaque `--color-surface` with a 1 px border |

### 4.6 Chat bubble (Agent Console)
Solid, never glass. Max width 85 %, `--radius-l` with a 6 px tail corner, `--text-body`, `overflow-wrap: anywhere`, code in a raised `pre` with horizontal scroll.
| Variant | Look |
|---|---|
| User | Right-aligned, `--color-accent` background, `--color-on-accent` text |
| Agent | Left-aligned, `--color-surface-raised`, `--color-text`, a visible "Agent" label (`--text-caption2`, uppercase) |
| Streaming | Agent look plus a blinking caret block after the last word (static caret under reduced motion); container `aria-busy="true"`; a polite live region announces in chunks (sentence end or every 2 s), not per token; a visible Stop button |
| Error | Agent look, 2 px `--color-danger` left border, warning icon, a sentence ("That didn't send. Try again.") and a Retry button |
| Queued / sending | User look at 70 % opacity plus "Sending…" label |
| Focus | Bubbles are not focusable; Copy and Retry buttons inside have the focus ring |

### 4.7 Diff view (console proposals)
Monospace (`ui-monospace, "SF Mono", Menlo, monospace`), `--text-footnote`, on `--color-surface`, horizontal scroll inside, a line-number gutter. Each row: gutter, marker column, text. Meaning is never colour alone.
| Row | Marker (always rendered, `aria-hidden="false"`) | Background | Extra |
|---|---|---|---|
| Added | `+` in `--color-diff-add`, bold | `--color-diff-add-bg` | visually hidden "added line" before the text |
| Removed | `-` in `--color-diff-del`, bold | `--color-diff-del-bg` | visually hidden "removed line"; text not struck through |
| Context | blank | none | |
| Hunk header | `@@ ... @@` in `--color-text-muted` on raised | `--color-surface-raised` | sticky within the file |
| File header | file path in `--color-text` semibold, with "added / changed / removed" word | raised | |
| Collapsed unchanged | "Show 24 unchanged lines" button (44 px) | | |
| Focus | Scroll container is focusable (`tabindex="0"`, `role="region"`, label "Changes in <file>") with the focus ring | | |
| Blocked file | Row with danger left border, icon and "Not allowed to change this file" | | |
| Empty | "No changes in this file" | | |

### 4.8 Header (top)
Regular glass bar, `--header-height`, sticky, safe-area top padding. Left: back button (clear-glass icon, 44 px) on drill-down screens; centre: page title (`--text-headline`, display font on Home); right: Help (same place on every screen, WCAG 3.2.6) and account.
| State | Spec |
|---|---|
| Default | Glass, `--glass-edge` highlight, gold hairline `--deco-rule` 1 px under it |
| Scrolled | Shadow strengthens from none to `--glass-shadow` (fade 150 ms) |
| Over a photo (recipe) | Back and favourite are icon-only clear glass over `--glass-dim`; the title scrolls in only after the photo leaves |
| Offline | A text pill "Offline" with an icon next to the title (not colour alone) |
| Fallback | Opaque surface |

### 4.9 Footer navigation (tab bar)
Floating regular-glass pill (as `.tabbar` in `app.css`): Snap, My Bar, Favourites, Settings. Icon 24 px over a `--text-caption2` label, always both.
| State | Spec |
|---|---|
| Default | `--color-text-muted` icon and label |
| Active (`aria-current="page"`) | Coral pill background `--color-accent`, `--color-on-accent` icon and label (4.5:1 verified) |
| Hover | Raised-surface 40 % background |
| Pressed | scale .96 |
| Focus-visible | Focus ring, 2 px offset, not clipped by the pill |
| Badge (count) | Number in a 20 px `--color-accent-2` dot with `--color-on-accent-2` text, plus label text in `aria-label` |
| Keyboard open | Hidden while an input is focused on small screens only if the layout would be covered |
| Fallback | Opaque surface with the 2 px border in More Contrast |

### 4.10 Buttons
Pill, `--target-min` high, `--weight-semibold`. Icon-only buttons need an accessible name.
| Kind | Look |
|---|---|
| Primary | `--color-accent` bg, `--color-on-accent` label. One per screen. The Snap button is primary on regular glass with a coral fill |
| Secondary | `--color-surface-raised`, `--color-text`, 1 px `--color-border` |
| Tertiary / text | transparent, `--color-link` label, underline on hover |
| Aqua (optional confirm, "Use these ingredients") | `--color-accent-2` bg, `--color-on-accent-2` label; never next to a primary on the same screen |
| Destructive | secondary look with `--color-danger` label and a trash icon; confirm in a sheet |
| Icon-only on photo | Clear glass over dim, white icon, >= 3:1 |
States for every kind: default, hover, pressed (scale .97), focus-visible (ring), disabled (see 3), loading (spinner, label kept, `aria-busy`), error (the action's error shows in a nearby message, not in the button).

### 4.11 Inputs
Solid `--color-surface-raised`, 1 px `--color-border`, `--radius-m`, min 48 px high, `--text-body` (16 px or more so iOS does not zoom), visible label above (placeholder is a hint, not a label).
| State | Spec |
|---|---|
| Default | As above |
| Hover | border `--color-text-muted` |
| Focus | 3 px focus ring plus border `--color-focus` |
| Filled | Same, text `--color-text` |
| Disabled | 50 % opacity, not-allowed cursor, label stays 4.5:1 |
| Error | 2 px `--color-danger` border, danger icon, message below in `--color-danger` (`aria-describedby`, `aria-invalid`) |
| Success | Check icon plus text only when it helps (e.g. "Email confirmed") |
| Loading (async lookup) | Spinner at the trailing edge, `aria-busy` |
| Password | Show/hide button 44 px; paste and password managers allowed |
| Search / add ingredient | Trailing "Add" button is a real button; Enter also adds |

### 4.12 Toasts and banners
Regular glass for transient toasts (text is short, 4.5:1 verified on regular glass); persistent banners (offline, update available) are solid `--color-surface-raised`. Sit above the tab bar (`bottom: tabbar + space-5`), one at a time, `role="status"` (errors `role="alert"`).
| Kind | Look |
|---|---|
| Info | Icon (info) + text, hairline `--color-border` |
| Success | Check icon + text, aqua icon |
| Warning | Triangle icon + text, `--color-warn` icon |
| Error | Alert icon + text, 2 px `--color-danger` left border, stays until dismissed |
| With action | Action is a tertiary button on the right (44 px), e.g. "Undo", "Reload" |
| Dismiss | Auto after 5 s for info/success (paused on hover and focus, not for errors); close button always present on banners |
| Motion | Slide 12 px and fade 220 ms; reduced motion: fade only |

## 5. Motion
`--dur-fast` 150 ms (press), `--dur-base` 220 ms (hover, toast), `--dur-slow` 300 ms (sheet). Springs only for press and sheet; `--ease-out` for the rest. Reduced motion zeroes durations; also drop shimmer, parallax and the card photo zoom.

## 6. Hand-off notes for implementation (Kit)
* Use tokens only; no raw colours. New tokens beyond the old set: `--color-accent-2`, `--color-on-accent-2`, `--color-link-2`, `--color-warn`, `--color-deco`, `--color-diff-*`, `--glass-thick-*`, `--glass-clear-*`, `--glass-dim`, `--glass-highlight`, `--glass-edge`, `--bg-atmosphere`, `--deco-rule`, `--deco-sunburst`, `--clip-deco`, `--font-display`, `--tracking-caps`, `--header-height`.
* `app.css` still works unchanged (all old names kept); to get the full look, set `body { background: var(--color-bg) var(--bg-atmosphere) fixed }`, use `--font-display` on `h1` and drink names, and add the glass edge to `.tabbar`.
* Theme: default follows the OS; the Settings toggle sets `data-theme="light|dark"` on `<html>` (and removes it for "System").
* Do not use `--color-link` on glass (it measures below 4.5:1 on light regular glass over a black page); links live on solid surfaces.
