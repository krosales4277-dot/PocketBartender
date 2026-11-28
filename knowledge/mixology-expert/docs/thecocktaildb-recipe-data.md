# TheCocktailDB recipe data: what the records really look like

Sources: https://www.thecocktaildb.com/AGENTS.md · https://www.thecocktaildb.com/api.php · live records 11007 Margarita, 11006 Daiquiri, 11004 Whiskey Sour (key 1, 2026-11-28; in `../examples/fixtures/drinks.json`).

Rules from AGENTS.md: pair `strIngredientN` with `strMeasureN`, keep order, trim, skip null/empty; "A measure can be blank even when its ingredient exists"; "Do not invent missing quantities or silently substitute ingredients"; credit TheCocktailDB.

Real-world quirks seen in the live data (design for them):
* **Trailing spaces** in every measure: `"1 1/2 oz "`.
* **Whole fruit with a juice measure**: Daiquiri has `Lime` + `"Juice of 1/2 "`; Whiskey Sour has `Lemon` + `"Juice of 1/2 "`. Treat `Lime`/`Lemon` + "Juice of" as **lime/lemon juice**.
* **Same ingredient twice** with different roles: Whiskey Sour lists `Lemon` (juice) and `Lemon` `"1/2 slice "` (garnish). Don't double-count; the slice is a garnish.
* **Counts, not volumes**: `Cherry` `"1 "` (garnish).
* **Missing measures**: Margarita's `Salt` has `null` (rim).
* **`strIBA` is not reliable alone**: the Daiquiri has tag `IBA` but `strIBA: null`; Whiskey Sour has `strIBA: "Unforgettables"`. Treat a drink as an IBA classic if `strIBA` is set **or** `strTags` contains `IBA`.
* Sugar appears as `Powdered sugar` in tsp, not syrup in oz — balance maths must convert (1 tsp sugar ≈ 4 g; treat as sweet, ~1 tsp ≈ 7.5 ml 1:1 syrup equivalent — inference).
* `strAlcoholic` values: `Alcoholic`, `Non alcoholic`, `Optional alcohol`.
* **Specs can differ from modern bar specs**: TheCocktailDB's Margarita is 45 ml tequila, 15 ml triple sec, 30 ml lime (lime-heavy); Jerry Can's is 50 / 20 / 15. Show the record's measures as given; balance only breaks ties between drinks the person can already make (see `../examples/02-rank-for-my-bar.ts`).
