---
name: accessibility-wcag22
description: "Make Pocket Bartender meet WCAG 2.2 AA on phones: target size, focus, contrast (including on glass), screen readers, live regions, reduced motion, accessible login. Use when designing, building or testing any UI."
metadata:
  roster-id: S24
  owner: ux-designer-apple-hig
---

# Accessibility (WCAG 2.2 AA)

Background: `docs/05-testing-and-accessibility.md` §3.

## Must-haves
- The camera is never the only way: manual ingredient entry is a first-class path.
- Touch targets ≥ 44×44 px (WCAG minimum 24×24 with spacing, 2.5.8).
- Focus visible and never hidden under sticky bars (2.4.11): `scroll-padding-bottom` for the tab bar/snap bar.
- Contrast ≥ 4.5:1 text, 3:1 large text and UI; on glass measure against the worst background; opaque fallback for `prefers-reduced-transparency` and `prefers-contrast: more`.
- Don't rely on colour alone (missing ingredients: icon + text).
- Real buttons/links with accessible names ("Remove Gin"); images `alt` = drink name; decorative icons `alt=""`.
- Live regions (`aria-live="polite"`) for results counts, analysis progress and streaming chat (announce in chunks, not tokens).
- Gestures have tap alternatives (2.5.7). Respect `prefers-reduced-motion`.
- Text zoom to 200% without horizontal scroll; support Dynamic Type-like scaling via rem units.
- Sign-in, create account and reset allow paste and password managers, offer Continue with Google, no puzzles (3.3.8, D7).
- Consistent help location (3.2.6); no redundant entry (3.3.7).
- Diffs in the console readable as text (+/− markers), not colour only.

## Checks
axe in Playwright on every screen; manual VoiceOver (iPhone) and TalkBack (Android) passes before release; keyboard-only for the console.
