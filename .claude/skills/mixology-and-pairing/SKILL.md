---
name: mixology-and-pairing
description: "Drink knowledge for ranking suggestions in Pocket Bartender: ingredient canonical names and synonyms, required vs garnish, balance templates, the scoring formula, and food and weather pairing rules. Use when changing matching, scoring or pairing."
metadata:
  roster-id: S15
  owner: mixology-expert
---

# Mixology and pairing

Background and sources: `docs/01-use-case-and-perfect-drink.md` §5–6.

## Normalisation
- Map brands and forms to TheCocktailDB names: Tanqueray → Gin, Bacardi → Light rum, Cointreau → Triple sec, Coke → Coca-Cola. A whole lime implies Lime juice and a lime garnish; sugar implies Sugar syrup.
- Category stand-ins (Bourbon for Whiskey, Dark rum for Rum) count as **substitutions**: allowed, penalised, always shown.
- Keep the synonym table in `src/lib/ingredients.ts`; every entry needs a test.

## Required vs optional
Optional: garnishes (cherry, olive, mint sprig, peel/twist, nutmeg, cinnamon stick), measures saying "garnish"/"to taste"/"optional", and the user's staples (ice, water, salt, sugar).

## Score (starting weights, tune with users)
`100·coverage − 25·missing − 8·substitutions + 10·exact + 6·IBA + 5·balance + preferences + pairing` (IBA = `strIBA` set **or** tag `IBA`). Working code on real records: `knowledge/mixology-expert/examples/`.

## Balance templates (tie-breaker only)
- Sour 2:1:1 spirit : citrus : sweet (sweet 0.75–1). Liqueurs and sweet vermouth count as sweet.
- Punch: 1 sour, 2 sweet, 3 strong, 4 weak.
- Highball: spirit plus a larger amount of mixer. Stirred spirit-forward: mostly spirit, small sweet/bitter.
- Measures → ml: oz 30, cl 10, tsp 5, tbsp 15, dash 1, splash 5. Unparseable → neutral 0.5.

## Food pairing
Match intensity first; then complement or contrast. Fatty/fried → acidic or bubbly. Spicy → lower alcohol, a little sweet, citrus. Bold/smoky → spirit-forward. Delicate → light and bright. Dessert → drink at least as sweet, or coffee/cream.

## Weather (optional, see `open-meteo`)
Hot → long, iced, citrusy, lower ABV. Cold → warm or spirit-forward. Weather is a small bonus, never a filter.

## Articles
Technique links (e.g. National Bartending's drink-making articles) are outbound links only (D5). Keep the list in `src/content/articles.ts` and check links work each release.
