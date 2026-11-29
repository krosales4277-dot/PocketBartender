# Scoring (src/lib/match.ts)

Pure and dependency-free. No weather term (D6). Display rule from D8.

```
raw = 100*coverage - 25*missing - 8*substitutions + 10*exact + 6*IBA + 5*balance
MAX_RAW = 100 + 10 + 6 + 5 = 121          (derived from WEIGHTS in match.ts)
display (0-100) = clamp(round(raw / 121 * 100), 0, 100)
sort = raw, then name
```

The scale is fixed (D8 follow-up): a drink's score never changes with the other drinks in the list. Penalties can push raw below 0; display clamps at 0.

| Display | Band (`scoreBand`) |
|---|---|
| 80-100 | Great |
| 40-79 | Good |
| 0-39 | Partial |

With an empty My bar `hasScore(bar)` is false and `rankDrinks` sets `scored: false` on every row: the UI shows no score then (AC-HOME-4).

- **coverage**: required ingredients you have (or can substitute) / required ingredients. Required excludes garnishes, rims (salt), measures saying garnish/to taste/optional/slice/wedge/twist/peel/wheel/sprig, and the staples the user declared (`opts.staples`).
- **missing**: required ingredients neither on My bar nor substitutable. **substitutions**: category stand-ins (for example Bourbon for Blended whiskey); allowed, penalised, always shown by `reasons()`.
- **My bar** and recipe lines are read through synonyms (Cointreau = Triple sec, Tanqueray = Gin, Whisky = Whiskey, Club soda or Seltzer = Soda water, Caster sugar = Sugar; full table in `src/lib/ingredients.ts`) and implications (a Lime gives Lime juice; Sugar gives Sugar syrup and Powdered sugar).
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

Display = round(118.5 / 121 x 100) = round(97.93) = **98**, in any list. Only a perfect-balance IBA drink with everything on the bar reaches 121 = 100. With no staples declared and Ice or Water in a recipe, those count as required; pass the user's staples.

## Reasons (`src/lib/reasons.ts`)

`reasons(drink, bar, { source?, pairing? })` returns up to 3 `{ key, params }`, in this order: `allHave`, `missingOne {name}`, `missingFew {a, b}`, `substitution {have, need}`, `iba`, `balance {template}`, `classic`, `popular`, `pairing {reason}`. `a` = have + substitutions, `b` = required count. `allHave` is not shown when a substitution is used. `iba` is suppressed for `source = "classics"`. `balance` needs a known family and score >= 0.6, template shown as sour, dry sour or liqueur sour. Keys map to `why.<key>` in `docs/design/copy.md`.

## Other rules in code

- `alcoholLabel`: unknown, null or empty `strAlcoholic` is shown as Alcoholic; "Non alcoholic", "Non-alcoholic" and extra spaces are normalised.
- `src/lib/allergens.ts`: whole-word, case-insensitive keywords (dairy, egg, nuts, fish incl. Worcestershire) decide only whether to show the "recipe source, not an allergen guide" notice. Plant milks and cream of coconut are not flagged as dairy.
- `src/data/classic-picks.ts`: explicit IBA name to TheCocktailDB id table, rotated by UTC day.

## Open choices

- The synonym, implication, stand-in and garnish tables live in `src/lib/ingredients.ts`; `match.ts` re-exports `canonical` and `expandBar`. Every synonym has a ranking test in `tests/unit/ingredients.test.ts`.
- With an empty My bar `reasons()` skips allHave, missingOne, missingFew and substitution (nothing is "had" or "missing").
- `ALCOHOL_NOTE` stays "Please drink responsibly."; the unused `NON_ALCOHOLIC_ALTERNATIVE` was removed (the UI uses `nonAlcPick` in `src/views/copy.ts`).
- Both article links could not be re-checked in this round: the network proxy returned 403 for www.nationalbartenders.com. Re-check by hand before release.
- IBA membership of the classics list should be re-checked against iba-world.com when reachable; names with no TheCocktailDB record are skipped, never invented.
