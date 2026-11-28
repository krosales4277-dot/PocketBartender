---
name: thecocktaildb
description: "Use TheCocktailDB API correctly in Pocket Bartender: endpoints, drink-record fields, free key 1 vs Premium, image sizes, attribution and the never-invent-a-recipe rules. Use when fetching, caching, parsing or displaying recipe data."
metadata:
  roster-id: S14
  owner: api-integration-expert
---

# TheCocktailDB

Full notes: `docs/01-use-case-and-perfect-drink.md`.

- Base: `https://www.thecocktaildb.com/api/json/v1/{KEY}/`. Key `1` = development/education only. **Premium key** (one-off fee) is required for public release and app stores; then it's a secret (`COCKTAILDB_API_KEY`), so calls go through our `drinks` function.
- Free: `search.php?s=` / `?f=` / `?i=`, `lookup.php?i=` / `?iid=`, `random.php`, `filter.php?i=` / `?a=` / `?c=` / `?g=`, `list.php?c|g|i|a=list`.
- Premium only: multi-ingredient `filter.php?i=A,B,C`, `randomselection.php`, `popular.php`, `latest.php`, full lists (free `list.php?i=list` stops at 100).
- `filter.php` returns summaries (`idDrink`, `strDrink`, `strDrinkThumb`). Always `lookup.php?i=<id>` before showing a recipe or claiming a user can make it.
- Record fields: `idDrink`, `strDrink`, `strCategory`, `strAlcoholic` (`Alcoholic` / `Non alcoholic` / `Optional alcohol`), `strGlass`, `strInstructions` (+ `ES`,`DE`,`FR`,`IT`,`ZH-HANS`,`ZH-HANT`), `strDrinkThumb`, `strIngredient1..15` + `strMeasure1..15` (pair by index, skip empty, measures may be blank/free text with trailing spaces), `strTags`, `strIBA`, `strImageSource`, `strImageAttribution`, `strCreativeCommonsConfirmed`, `dateModified`.
- Images: `{strDrinkThumb}/small` (200), `/medium` (350), `/large` (500). Ingredients: `/images/ingredients/<Name>.png` (+ `/small|/medium|/large`), URL-encoded.
- Empty results (`drinks: null` or a no-data string): treat as not found. **Never invent a recipe, quantity or substitution.**
- Data quirks seen in live records (`knowledge/mixology-expert/docs/thecocktaildb-recipe-data.md`): `strIBA` can be null on IBA drinks (also check `strTags` for `IBA`); `Lime`/`Lemon` with "Juice of 1/2" means juice; the same ingredient can appear twice (juice and garnish slice); measures have trailing spaces.
- Link each drink to `https://www.thecocktaildb.com/drink/{idDrink}` and show: "Recipe data and imagery: TheCocktailDB".
- Use the JSON API only; don't scrape the website; don't resell.
