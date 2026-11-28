# Apple HIG: Color, and contrast from Accessibility

Sources (read 2026-11-28): https://developer.apple.com/design/human-interface-guidelines/color · https://developer.apple.com/design/human-interface-guidelines/accessibility

* "Avoid using the same color to mean different things." "Use color consistently throughout your interface."
* "Avoid relying solely on color to differentiate between objects, indicate interactivity, or communicate essential information."
* "Make sure all your app's colors work well in light, dark, and increased contrast contexts." Prefer system/dynamic colors that adapt.
* Color on Liquid Glass: tinting gives "the appearance of colored or stained glass… useful for drawing emphasis to a specific control, like a primary call to action". "To emphasize primary actions, apply color to the background rather than to symbols or text." (Our amber Snap button = tinted glass.)
* Tab bars: "Avoid applying a similar color to tab labels and content layer backgrounds."

## Minimum contrast (HIG Accessibility)
| Text size | Weight | Minimum ratio |
|---|---|---|
| Up to 17 pt | All | 4.5:1 |
| 18 pt | All | 3:1 |
| All | Bold | 3:1 |
"If your app supports Dark Mode, make sure to check the minimum contrast in both light and dark appearances." Provide a higher-contrast scheme when Increase Contrast is on. (WCAG 2.2 AA uses the same 4.5:1 / 3:1 thresholds.)
