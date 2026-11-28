---
name: apple-liquid-glass-visual-design
description: "Apple Liquid Glass-style visual design for Pocket Bartender on the web: translucent layered materials, depth, typography, colour, dark mode, icons and motion, with accessible fallbacks. Use when designing or reviewing how any screen looks."
metadata:
  roster-id: S21
  owner: ui-designer-apple-liquid-glass
---

# Liquid Glass visual design (web)

Goal: the feel of Apple's Liquid Glass (translucent, layered, light-reactive surfaces floating over content) built with web CSS, without hurting legibility. Check Apple's current Human Interface Guidelines (developer.apple.com/design/human-interface-guidelines) for Materials, Color, Typography and Motion before major decisions.

## Materials
- Glass is for **controls and navigation that float over content** (tab bar, toolbars, sheets, chips, the Snap button), not for content itself (recipe text, lists).
- CSS (measured, see `knowledge/ui-designer-apple-liquid-glass/examples/01-check-contrast.ts`): regular glass `background: rgb(28 28 30 / 0.80); backdrop-filter: blur(24px) saturate(180%)` plus a 1 px inner highlight border and a soft shadow. 0.72 failed contrast for muted text over a white photo.
- Clear glass (`rgb(255 255 255 / 0.12)`) only for **icon-only** controls over photos, always over a **55 %** black dim layer: HIG suggests 35 %, but that measured 1.93:1 over a white photo. Text labels always sit on regular glass.
- Always provide a solid fallback: `@supports not (backdrop-filter: blur(1px))`, `@media (prefers-reduced-transparency: reduce)` and `(prefers-contrast: more)` → opaque surfaces.
- Text on glass must still meet 4.5:1 against the **worst-case** background behind it; add a tint layer if needed.

## Typography and colour
- System font stack (`-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`); a clear type scale (large titles for drink names).
- Dark-first "bar at night" palette with a warm accent; full light mode too (`prefers-color-scheme`).
- Drink photos are the hero: let them show through glass layers; don't put text directly on busy photos without a scrim.

## Motion
- Subtle, physical (springy) transitions for sheets and chips; 150–300 ms.
- `prefers-reduced-motion: reduce` → fades only, no parallax or wobble.

## Deliverables
Tokens in `src/styles/tokens.css` (see `design-system-tokens`), component specs with states (default, pressed, focused, disabled, loading), and annotated screenshots. Review with Wren for usability before handing to `mobile-pwa-expert`.
