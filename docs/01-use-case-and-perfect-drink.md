# 01 · Use case and how to pick the "perfect drink"

> Researched 2026-11-28. Audience: the agents that will build Pocket Bartender.
> Sources are listed at the end of this file; anything marked **(inference)** is our own design reasoning, not a quote from a source.

## 1. The product in one paragraph

The user points their phone at what they have (a shelf of bottles, the fridge door, a bowl of limes, or the plate they are eating) and Pocket Bartender suggests drinks they can make **right now** with what they have, ranked best-first, including non-alcoholic options. Every recipe comes from TheCocktailDB; Claude only *looks at the photo* and *explains/ranks*. Claude never invents a recipe.

## 2. User flows

| # | Flow | Input | Output |
|---|------|-------|--------|
| A | **Snap my bar** | Photo of bottles/fridge/pantry | Editable list of detected ingredients, then ranked drinks |
| B | **Snap my food** | Photo of a meal | Dish + flavour profile, then drinks that pair with it (filtered by what's in "My bar", if set) |
| C | **Type it** | Manual chips / search (accessibility + no-camera fallback) | Same as A |
| D | **Mocktails only** | Toggle | Same ranking, restricted to `strAlcoholic` = `Non alcoholic` (or `Optional alcohol`) |
| E | **Recipe view** | Tap a result | Image, ingredients with measures, glass, instructions, "you're missing X", attribution link, and "Learn the technique" links to external drink-making articles (e.g. National Bartending), opened on the publisher's site, never proxied (decision D5) |

Design rules for every flow **(inference)**:

1. **Confirm before matching.** Vision is fallible (Claude's docs warn about low-quality, rotated or tiny images and approximate counting). Show detected ingredients as removable chips with an "add" box before searching.
2. **Persist "My bar"** on the device (IndexedDB/localStorage) so a user snaps once and reuses it. Nothing about the user needs to go to a server.
3. **Pantry staples** (ice, water, sugar, salt) are a user setting, not assumed silently.
4. **Always label alcoholic drinks** and offer a non-alcoholic alternative (TheCocktailDB's own responsible-use guidance).

## 3. TheCocktailDB: what the API actually gives us

### 3.1 Access rules (important for launch)

* Base URL: `https://www.thecocktaildb.com/api/json/v1/{API_KEY}/`. The **test key `1`** is for "development of your app or for educational use".
* "You must sign up to Premium API for a small one-off fee if you want a production API key if releasing publicly on an appstore." The page currently lists **$10**. AGENTS.md says: "Publicly released applications and production services should obtain the appropriate production or Premium access."
* **Premium-only:** multi-ingredient filter (`filter.php?i=Dry_Vermouth,Gin,Anis`), `randomselection.php`, `popular.php`, `latest.php`, and full lists ("list the full database rather than limited to 100 items").
* **Use the JSON API, don't scrape HTML**, credit TheCocktailDB, don't resell the API.
* Consequence **(inference)**: once we have a premium key it is a **secret**, so all CocktailDB calls should go through a Netlify Function proxy (see `03-architecture-netlify.md`). During development, key `1` can be used directly.

> We checked these live: `list.php?i=list` with key `1` returns **exactly 100** ingredients (alphabetical, "151 proof rum", "7-Up", "Absinthe", …), so the free ingredient list is truncated. `search.php?f=s` returned 25 **full** drink records (all ingredient/measure fields).

### 3.2 Free (key `1`) endpoints we will use

| Purpose | Endpoint | Returns |
|---|---|---|
| Drinks containing one ingredient | `filter.php?i=Gin` | Summaries only: `strDrink`, `strDrinkThumb`, `idDrink` |
| Full recipe | `lookup.php?i=11007` | Full record |
| Search by name | `search.php?s=margarita` | Full records |
| All drinks by first letter | `search.php?f=a` | Full records |
| Ingredient by name (validation, description) | `search.php?i=vodka` | Ingredient record |
| Ingredient by ID | `lookup.php?iid=552` | Ingredient record |
| Non-alcoholic list | `filter.php?a=Non_Alcoholic` | Summaries |
| Filters by category/glass | `filter.php?c=Cocktail`, `filter.php?g=Cocktail_glass` | Summaries |
| Lookup lists | `list.php?c=list`, `?g=list`, `?i=list` (100 max on free), `?a=list` | Names |
| Random | `random.php` | One full record |

### 3.3 Drink record fields (from `lookup.php?i=11007`, Margarita)

| Field | Example | How we use it |
|---|---|---|
| `idDrink` | `"11007"` | Stable key; link `https://www.thecocktaildb.com/drink/{idDrink}` |
| `strDrink` | `"Margarita"` | Title; also the image `alt` text |
| `strDrinkAlternate` | `null` | ignore |
| `strTags` | `"IBA,ContemporaryClassic"` | Comma list → tag chips, search boosts |
| `strCategory` | `"Ordinary Drink"` | Filter (Cocktail, Shot, Punch / Party Drink, Coffee / Tea, …) |
| `strIBA` | `"Contemporary Classics"` | Non-null ⇒ an International Bartenders Association official cocktail → "classic" badge and a reliability boost |
| `strAlcoholic` | `"Alcoholic"` | `Alcoholic` / `Non alcoholic` / `Optional alcohol` → mocktail filter and labels |
| `strGlass` | `"Cocktail glass"` | Display; optional "I have this glass" preference |
| `strInstructions` (+`ES`,`DE`,`FR`,`IT`,`ZH-HANS`,`ZH-HANT`) | text | Steps; i18n for free |
| `strDrinkThumb` | `https://www.thecocktaildb.com/images/media/drink/5noda61589575158.jpg` | Image; append `/small` (200²), `/medium` (350²), `/large` (500²) |
| `strIngredient1..15` / `strMeasure1..15` | `"Tequila"` / `"1 1/2 oz "` | Pair by index N; skip null/empty ingredient; **measure may be blank or free text** |
| `strImageSource`, `strImageAttribution`, `strCreativeCommonsConfirmed` | Wikimedia URL, `"Cocktailmarler"`, `"Yes"` | Show image credit when present |
| `dateModified` | `"2015-08-18 14:42:59"` | Cache invalidation |

Ingredient images: `https://www.thecocktaildb.com/images/ingredients/Gin.png` (+ `/small`, `/medium`, `/large`, or the older `gin-small.png` 100², `gin-medium.png` 350², `gin.png` 700²). URL-encode names.

Official agent guidance from TheCocktailDB (AGENTS.md) that we adopt as hard rules:

* "Use each candidate's `idDrink` with the lookup endpoint before presenting a recipe. Filter responses contain summaries."
* "Preserve the recipe's stated measures and instructions. Do not invent missing quantities or silently substitute ingredients."
* "Never imply that an ingredient-filter response proves a user has everything needed; perform a full drink lookup first."
* "Searches and lookups can return an empty or no-data result. Treat that as 'not found' … do not fabricate a recipe." (Note: the API returns `{"drinks": null}` or `{"drinks":"no data found"}` style payloads; code must handle both **(inference — handle defensively)**.)
* Attribution: `Recipe data and imagery: TheCocktailDB (https://www.thecocktaildb.com/)`.

## 4. Candidate retrieval (free tier vs premium)

**Premium key (recommended before public launch):** one call to `filter.php?i=A,B,C` returns drinks containing *all* listed ingredients; then `lookup.php` for details.

**Free key strategy (development, and a fallback) (inference):**

1. Canonicalise each detected ingredient to a TheCocktailDB name (section 5).
2. For each ingredient call `filter.php?i=<name>` (parallel, cached ~24 h in Netlify Blobs; ingredient→drink lists rarely change).
3. Build a map `idDrink → hits` (how many of the user's ingredients each drink uses). Keep the top ~25 by hits.
4. `lookup.php?i=<id>` for those (cached per id for ~7 days, keyed with `dateModified`).
5. Score the full records (section 6).

**Catalogue-cache alternative (inference):** `search.php?f=a…z` and `0…9` returns full records, so about 36 calls could build a local catalogue that a Scheduled Function refreshes weekly into Netlify Blobs. Matching then becomes a pure in-memory computation (fast, offline-capable, no per-request fan-out). Before using this, re-read the Terms of Use (`/terms_of_use.php`): the API is used as intended, but bulk caching for a public app is exactly the kind of production use the premium key is for. **Recommendation:** buy the premium key, then use the catalogue cache to keep latency low and be a polite API citizen.

## 5. Ingredient normalisation (the step that makes or breaks matching)

The photo gives "a bottle of Tanqueray", "half a lime", "Coke". TheCocktailDB wants `Gin`, `Lime` / `Lime juice`, `Coca-Cola`. Plan **(inference)**:

* Ask Claude for **structured output** per item: `{ detected: "Tanqueray London Dry", canonical: "Gin", category: "spirit|liqueur|wine|mixer|juice|fruit|herb|syrup|dairy|other", confidence: 0-1 }` with the canonical list as guidance (see `03-architecture-netlify.md` for the code shape).
* Validate every `canonical` against our ingredient dictionary; unknown names go through `search.php?i=` and, failing that, are shown to the user as "not recognised".
* Keep a hand-maintained **synonym/implication table**, e.g.:
  * a whole `Lime` implies `Lime juice` and `Lime peel`/wedge garnish; same for lemon, orange;
  * `Sugar` implies `Sugar syrup` / `Simple syrup` (user can make it);
  * brand → generic (`Tanqueray` → `Gin`, `Bacardi` → `Light rum`, `Cointreau` → `Triple sec`, `Coke` → `Coca-Cola`).
  * category fallbacks with a penalty (`Dark rum` can stand in for `Rum`; `Bourbon` for `Whiskey`), shown as "substitution" — never silent (AGENTS.md rule).
* Case-insensitive, trimmed comparison; TheCocktailDB names are inconsistently cased.

## 6. Ranking: what "perfect" means

There is no "perfect" field in the API; we compute it. Score each fully-looked-up drink:

```
score = 100 * coverage                      // share of required ingredients the user has
      - 25  * missing_required_count        // each thing they'd have to buy
      - 8   * substitutions_used            // brand/category stand-ins
      + 10  * (exact_match ? 1 : 0)         // can make it with nothing else
      + 6   * (strIBA != null)              // canonical classic, well-tested spec
      + 5   * balance_score                 // 0..1, see 6.2
      + preference_terms                    // see 6.3
      + pairing_terms                       // food flow only, see 6.4
```

The weights are starting points to tune with real users **(inference)**.

### 6.1 Required vs optional ingredients

Treat as **optional** (don't count against coverage) **(inference)**: garnish-type items (cherry, olive, mint sprig, lemon/orange peel or twist, nutmeg, cinnamon stick), items whose measure contains "garnish"/"to taste"/"optional", and the user's declared staples (ice, water, salt, sugar). Show them as "nice to have".

### 6.2 Balance score (do the proportions make sense?)

Classic bartending templates give us a sanity check on a recipe's measures:

* **Sour family — 2:1:1** (spirit : citrus : sweet), "the template most bartenders learn first, sometimes called the golden ratio"; classics move off it (e.g. Whiskey Sour 45 ml bourbon : 25 ml lemon : 20 ml syrup). Sweet range 0.75–1 part depending on taste and the juice.
* **Sweet and sour cancel each other**: a liqueur or sweet vermouth sweetens as surely as syrup, so a recipe using one needs less syrup.
* **Punch — "one of sour, two of sweet, three of strong, four of weak"** (lime : sweet : rum : water), per the Oxford Companion as quoted by Jerry Can Spirits.
* Highballs: spirit topped with a larger amount of mixer; spirit-forward stirred drinks (Old Fashioned/Manhattan style) are mostly spirit with small sweet/bitter modifiers **(general bartending knowledge; use only as a soft signal)**.

Implementation **(inference)**: parse `strMeasure` (free text: `"1 1/2 oz"`, `"2 cl"`, `"1 tsp"`, `"Juice of 1/2"`, `"dash"`, `"top up"`) into ml with a conversion table (oz≈30 ml, cl=10 ml, tsp≈5 ml, tbsp≈15 ml, dash≈1 ml, splash≈5 ml); classify each ingredient into strong/sweet/sour/bitter/weak; detect the family from tags/category/ingredients; compare against the template; unparseable recipes get a neutral 0.5 rather than a penalty. Balance is a **tie-breaker**, never a reason to rewrite a recipe.

### 6.3 Preferences

User settings (stored on device): alcoholic / mocktail / either; favourite base spirits; flavour leaning (sweet, sour, bitter, fruity, creamy, herbal); strength (light/medium/strong, estimated from spirit share); glassware they own; "surprise me" (adds a small random term so results vary).

### 6.4 Food pairing (flow B)

Pairing advice from drink-pairing guides is consistent: **match intensity first**, then choose **complement (harmony) or contrast**, then fine-tune with temperature, carbonation and sweetness ("sweet should enhance, not dominate"). Plan **(inference)**:

1. Claude describes the dish as structured data: `{ dish, intensity: light|medium|bold, dominant: [salty, fatty, spicy, sweet, acidic, umami, smoky], cuisine }`.
2. Map to drink traits: fatty/fried → acidic or bubbly (cuts richness); spicy → lower-alcohol, slightly sweet, citrusy; bold/smoky → spirit-forward; light/delicate → light, bright drinks; dessert → drink at least as sweet as the dish or a coffee/cream drink.
3. Use those traits as `pairing_terms`, applied to candidates that the user can make (or show "great pairing, but you'd need X").
4. Claude may write a one-sentence "why this pairs" for the top 3, **given the recipe as input**.

## 7. Where Claude fits (and where it must not)

| Step | Claude? | Why |
|---|---|---|
| Photo → ingredient list | **Yes** (vision + structured output) | The hard perception problem |
| Food photo → dish profile | **Yes** | Same |
| Canonical name mapping | Yes, but **validated** against our dictionary | Avoid invented ingredients |
| Retrieving recipes | **No** — TheCocktailDB only | Ground truth, attribution |
| Scoring | **No** — deterministic code | Testable, fast, cheap |
| "Why this drink" blurb for top 3 | Optional, grounded in the record | Delight, not facts |

Image tips from Claude's vision docs: JPEG/PNG/GIF/WebP; max 8000×8000 px and 10 MB (base64) on the Claude API; standard tier max long edge **1,568 px**; tokens ≈ `⌈w/28⌉ × ⌈h/28⌉` (a 1568×1176 photo ≈ 56×42 = 2,352 tokens). **Resize and JPEG-compress on the phone before upload** (canvas → `toBlob('image/jpeg', 0.8)`), which also keeps us far below Netlify's 6 MB buffered request limit. Claude refuses to identify people, so photos with people still work for ingredients.

## 8. Responsible use (adopted from TheCocktailDB AGENTS.md)

* Clearly label alcoholic drinks; offer non-alcoholic alternatives.
* No encouragement of excessive drinking, drink-driving, or underage drinking; add a simple age acknowledgement on first launch **(inference)**.
* No medical/safety claims. Allergy questions: the database "is a recipe resource, not an allergen certification service" — tell users to check labels.
* Photos: process in memory, don't store by default; say so in the privacy note **(inference)**.

## Sources

* TheCocktailDB API page — https://www.thecocktaildb.com/api.php (endpoints, test key, premium, image sizes)
* TheCocktailDB AGENTS.md — https://www.thecocktaildb.com/AGENTS.md (fields, workflow, attribution, responsible use)
* Live responses: `lookup.php?i=11007`, `search.php?f=s`, `list.php?i=list` (key `1`, fetched 2026-11-28)
* Vibe Coding API Directory (where the API was found) — https://mcp-api.netlify.app/ ("APIs marked No key are safe to call straight from the browser"; keys belong in server functions)
* Claude vision docs — https://platform.claude.com/docs/en/build-with-claude/vision.md
* Jerry Can Spirits, "How to balance a cocktail" — https://jerrycanspirits.co.uk/guides/understanding-cocktail-balance/ (2:1:1, punch rhyme, sweet/sour seesaw)
* Runamok, "The golden ratio of sour cocktails" — https://runamokmaple.com/blogs/news/the-golden-ratio-of-sour-cocktails
* Popular Science, "Engineering the Sour" — https://www.popsci.com/article/science/engineering-sour/
* IBA official cocktail list — https://iba-world.com/cocktails/all-cocktails/ ; https://en.wikipedia.org/wiki/List_of_IBA_official_cocktails
* Food pairing guides — https://whiskeytangostore.com/blog/the-ideal-food-and-drink-pairings-for-better-taste ; https://medium.com/@martinjameswallis/how-to-pair-cocktails-with-food-the-beginners-framework-no-rules-to-memorise-bee00d186431
