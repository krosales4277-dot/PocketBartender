---
name: design-system-tokens
description: "Pocket Bartender's design tokens and component library: colour, glass levels, spacing, radius, type scale and motion as CSS custom properties shared by design and code. Use when adding or changing styles or components."
metadata:
  roster-id: S23
  owner: ui-designer-apple-liquid-glass
---

# Design system tokens

- One source: `src/styles/tokens.css` (CSS custom properties). Components use tokens only; no raw hex, px spacing or durations in components.
- Token groups:
  - Colour: `--color-bg`, `--color-surface`, `--color-text`, `--color-text-muted`, `--color-accent`, `--color-danger`, `--color-success`, each with light and dark values (`prefers-color-scheme` and `[data-theme]`).
  - Glass: `--glass-thin|regular|thick` (tint, blur, border, shadow) plus opaque fallbacks for reduced transparency / more contrast.
  - Spacing: 4-px scale `--space-1..8`. Radius: `--radius-s|m|l|pill`. Touch target: `--target-min: 44px`.
  - Type: `--font-sans`, sizes `--text-xs..3xl`, weights, line heights.
  - Motion: `--dur-fast|base|slow`, `--ease-spring`; zeroed under `prefers-reduced-motion`.
- Every colour pair used for text is checked for 4.5:1 (3:1 for large text and UI parts) in both themes; record results in `docs/design/contrast.md`.
- Component specs list states (default, hover, pressed, focus-visible, disabled, loading, error) and the tokens they use.
- Changing a token is a design change: Sable and Wren review it; `qa-engineer` reruns visual and contrast checks.
