# Apple HIG: Motion (+ Reduce Motion from Accessibility)

Sources (read 2026-11-28): https://developer.apple.com/design/human-interface-guidelines/motion · https://developer.apple.com/design/human-interface-guidelines/accessibility

* "Add motion purposefully, supporting the experience without overshadowing it. Don't add motion for the sake of adding motion."
* "Aim for brevity and precision in feedback animations."
* "Let people cancel motion… don't make people wait for an animation to complete before they can do anything."
* Avoid motion at the edges of the field of view (peripheral motion causes discomfort).
* With **Reduce Motion** on (HIG Accessibility): reduce automatic and repetitive animations including zooming, scaling and peripheral motion; "Tightening animation springs to reduce bounce effects"; "Replacing transitions in x-, y-, and z-axes with fades"; "Avoiding animating into and out of blurs" (relevant to glass!).
* Web: `@media (prefers-reduced-motion: reduce)` → fades only, no blur animations, durations ≤ 150 ms.
