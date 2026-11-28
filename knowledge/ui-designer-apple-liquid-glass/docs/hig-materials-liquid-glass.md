# Apple HIG: Materials and Liquid Glass

Source: https://developer.apple.com/design/human-interface-guidelines/materials (read 2026-11-28).

* Liquid Glass "forms a distinct functional layer for controls and navigation elements — like tab bars and sidebars — that floats above the content layer", letting content "scroll and peek through from beneath these elements".
* **Don't use it in the content layer**: "including it in the content layer can result in unnecessary complexity and a confusing visual hierarchy. Instead, use standard materials for elements in the content layer, such as app backgrounds." Exception: transient controls (sliders, toggles) take a glass look while being touched.
* Two variants:
  * **Regular** — "blurs and adjusts the luminosity of background content to maintain legibility". Use it "when background content might create legibility issues, or when components have a significant amount of text, such as alerts, sidebars, or popovers". Most system components use it.
  * **Clear** — "highly translucent", for components "that float above media backgrounds — such as photos and videos". If the content beneath is bright, "consider adding a dark dimming layer of 35% opacity".
* "Use vibrant colors on top of materials to help ensure legibility." "Thicker materials, which are more opaque, can provide better contrast for text… Thinner materials… help people retain their context."
* Standard iOS materials, thinnest to thickest: `ultraThin`, `thin`, `regular` (default), `thick`. Avoid the lowest-contrast (quaternary) label style on `thin`/`ultraThin`.
* The glass appearance changes when people turn on **Reduce Transparency** or **Increase Contrast** — our web version must do the same (`prefers-reduced-transparency`, `prefers-contrast: more`).

## Web translation for Pocket Bartender (inference)
| HIG | CSS |
|---|---|
| Regular glass (tab bar, sheets, chips bar, Snap button label) | `background: rgb(28 28 30 / 0.80); backdrop-filter: blur(24px) saturate(180%)` + 1 px light inner border (0.72 opacity was measured too thin: muted text fell to 3.19:1 over a white photo) |
| Clear glass over drink photos (icon-only controls, e.g. close/favourite on the recipe photo) | `background: rgb(255 255 255 / 0.12); backdrop-filter: blur(12px)` over a **55 %** black dim layer. Measured in `../examples/01-check-contrast.ts`: HIG's suggested 35 % gives only 1.93:1 for a white icon over a white photo; 55 % reaches 3:1 (non-text minimum). Text labels never go on clear glass. |
| Reduce Transparency / no `backdrop-filter` support | opaque `rgb(28 28 30)` |
| Content (recipe text, lists) | solid surfaces, no glass |
