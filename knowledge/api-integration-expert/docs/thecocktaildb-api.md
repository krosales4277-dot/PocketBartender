# TheCocktailDB: reference notes

Sources: https://www.thecocktaildb.com/api.php and https://www.thecocktaildb.com/AGENTS.md (read 2026-11-28). Live response: `lookup.php?i=11007` (see `../examples/fixtures/`).

* Base `https://www.thecocktaildb.com/api/json/v1/{API_KEY}/`. "You can use the test API key '1' during development of your app or for educational use." A production/Premium key is required "if releasing publicly on an appstore". Premium adds multi-ingredient `filter.php?i=A,B,C`, `randomselection.php`, `popular.php`, `latest.php`, and full lists ("rather than limited to 100 items"). We verified `list.php?i=list` returns exactly 100 ingredients with key 1.
* Workflow (AGENTS.md): "Use each candidate's idDrink with the lookup endpoint before presenting a recipe. Filter responses contain summaries." "Do not invent missing quantities or silently substitute ingredients." "Never imply that an ingredient-filter response proves a user has everything needed."
* Ingredients: pair `strIngredientN` with `strMeasureN`, keep order, trim, skip null/empty; a measure can be blank.
* Images: `{strDrinkThumb}/small` 200×200, `/medium` 350×350, `/large` 500×500.
* Attribution: "Recipe data and imagery: TheCocktailDB (https://www.thecocktaildb.com/)". Link drinks to `https://www.thecocktaildb.com/drink/{idDrink}`.
* "Use official API endpoints; do not scrape the website… Do not resell the API."
