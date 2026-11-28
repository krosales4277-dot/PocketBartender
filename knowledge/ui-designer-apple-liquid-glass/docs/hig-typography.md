# Apple HIG: Typography

Source: https://developer.apple.com/design/human-interface-guidelines/typography (read 2026-11-28).

* iOS: default text size **17 pt**, minimum **11 pt**.
* "Avoid light font weights. Prefer Regular, Medium, Semibold, or Bold font weights, and avoid Ultralight, Thin, and Light."
* System fonts: **SF Pro** (iOS/iPadOS system font, also rounded variants) and **New York** (serif). On the web use the system stack: `-apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif`.
* "Minimize the number of typefaces you use." Keep hierarchy when text scales; "keep primary elements toward the top of a view even when the font size is very large."
* Support larger text: HIG Accessibility asks to let people enlarge text "by at least 200 percent". On the web: `rem` units, no fixed heights on text containers.

## iOS text styles (Large, the default size)
| Style | Weight | Size pt | Leading pt |
|---|---|---|---|
| Large Title | Regular | 34 | 41 |
| Title 1 | Regular | 28 | 34 |
| Title 2 | Regular | 22 | 28 |
| Title 3 | Regular | 20 | 25 |
| Headline | Semibold | 17 | 22 |
| Body | Regular | 17 | 22 |
| Callout | Regular | 16 | 21 |
| Subhead | Regular | 15 | 20 |
| Footnote | Regular | 13 | 18 |
| Caption 1 | Regular | 12 | 16 |
| Caption 2 | Regular | 11 | 13 |
