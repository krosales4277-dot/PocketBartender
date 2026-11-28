# Scoring (src/lib/match.ts)

Pure and dependency-free. No weather term (D6). Display rule from D8.

```
raw = 100*coverage - 25*missing - 8*substitutions + 10*exact + 6*IBA + 5*balance
display (0-100) = raw / max raw in the result list * 100, floored at 0, rounded
sort = raw, then name
```

- **coverage**: required ingredients you have (or can substitute) / required ingredients. Required excludes garnishes, rims (salt), measures saying garnish/to taste/optional/slice/wedge/twist/peel/wheel/sprig, and the staples the user declared (`opts.staples`).
- **missing**: required ingredients neither on My bar nor substitutable. **substitutions**: category stand-ins (for example Bourbon for Blended whiskey); allowed, penalised, always shown by `reasons()`.
- **My bar** is expanded with synonyms (Cointreau = Triple sec, Tanqueray = Gin) and implications (a Lime gives Lime juice; Sugar gives Sugar syrup and Powdered sugar).
- **exact**: at least one required ingredient and none missing. **IBA**: `strIBA` set OR `strTags` contains `IBA` (D8).
- **balance** (0..1, tie-breaker): measures to ml (oz 30, cl 10, tsp 5, tbsp 15, dash 1, splash 5; "Juice of 1/2 lime" uses an estimated 30 ml per lime), compared with the sour templates 2:1:1, dry sour 3:1:0.5 and liqueur sour. Unparseable or no spirit/citrus: neutral 0.5.
- The ml yields and the sugar-to-syrup factor are estimates, not TheCocktailDB data; they only affect the 5-point balance term.

## Worked example: Margarita (11007), bar = Tequila, Triple sec, Lime juice

Record: Tequila 1 1/2 oz, Triple sec 1/2 oz, Lime juice 1 oz, Salt (rim); `strIBA` = "Contemporary Classics", tags `IBA,ContemporaryClassic`.

| Term | Working | Points |
|---|---|---|
| coverage | 3 of 3 required (Salt is an optional rim) | 100 |
| missing, substitutions | 0, 0 | 0 |
| exact | no missing | +10 |
| IBA | strIBA set | +6 |
| balance | spirit 45 ml : citrus 30 ml : sweet 15 ml gives 1.5 : 1 : 0.50. Distance to dry sour (3, 0.5) = hypot(-0.5, 0) = 0.5; to 2:1:1 = 0.559; to liqueur sour = 0.83. Best 0.5, so score 1 - 0.5 = 0.5 | 5 x 0.5 = +2.5 |
| **raw** | | **118.5** |

Raw exceeds 100 by design; the screen shows 0-100 (this drink alone, or the best of a list, shows 100). With no staples declared and Ice or Water in a recipe, those count as required; pass the user's staples.

## Open choices

- "max" in D8 is taken as the highest raw score in the list being shown, so display values change with the list. A fixed maximum (121 = 100+10+6+5) would be stable across lists; say if you prefer it.
- The synonym, implication and stand-in tables currently live in `match.ts`; they can move to `src/lib/ingredients.ts` when that file is created.
- The IBA name list in `src/data/classic-picks.ts` was written from memory of the IBA list (the web page was not reachable from this session). Names with no TheCocktailDB record must be skipped, never invented.
