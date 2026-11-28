# Apple HIG Accessibility + WCAG 2.2 (what Wren owns)

Sources (read 2026-11-28): https://developer.apple.com/design/human-interface-guidelines/accessibility · https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/

## HIG
* Control size on iOS: **default 44×44 pt, minimum 28×28 pt**.
* Contrast: up to 17 pt text **4.5:1**; 18 pt+ or bold **3:1**; check both light and dark; offer a higher-contrast scheme for Increase Contrast.
* "Convey information with more than color alone."
* "Describe your app's interface and content for VoiceOver."
* "Support larger text sizes… at least 200 percent."
* Reduce Motion: cut automatic/repetitive animation, zooming, scaling, peripheral motion; prefer fades; avoid animating into and out of blurs.

## WCAG 2.2 additions (W3C)
2.4.11 Focus Not Obscured (Minimum, AA) · 2.4.12 (Enhanced, AAA) · 2.4.13 Focus Appearance (AAA) · 2.5.7 Dragging Movements (AA): simple pointer alternative · 2.5.8 Target Size (Minimum, AA): 24×24 CSS px or spacing · 3.2.6 Consistent Help (A) · 3.3.7 Redundant Entry (A) · 3.3.8 Accessible Authentication (Minimum, AA) · 3.3.9 (Enhanced, AAA). 4.1.1 Parsing was removed.

Our bar: HIG's 44 px (stricter than WCAG's 24 px) for every touch target.
