# Classic picks: TheCocktailDB ids

Recorded live on 2026-11-28 with `search.php?s=<name>` (key `1`, at most 1 request per second). Names come from `IBA_CLASSIC_NAMES` in `src/data/classic-picks.ts` (Lou). Always `lookup.php?i=<id>` before showing a recipe.

**How these ids are used: `lookup.php?i=<id>` only.** The picks function never searches by name at run time and never trusts a name match; it looks each id up, validates the row and shows what TheCocktailDB returns. If a lookup is empty, that pick is skipped, never replaced by a guess. The table in `src/data/classic-picks.ts` (`IBA_CLASSICS`, `{ name, id }`) is the source of truth for the list; this note records where the ids came from. Spot-checked 2026-11-29: all 62 ids in Lou's file equal the ids below (only display names differ in the renames).

What we rely on here is that the record exists in TheCocktailDB. IBA membership of each drink must still be checked against iba-world.com later. "IBA flag" below means TheCocktailDB marks the record (`strIBA` set or tag `IBA`) and is only a hint; for example Last Word and Tom Collins have no flag but are IBA drinks.

## Found (exact or near-exact name match)

| Our name | idDrink | TheCocktailDB name | IBA flag |
|---|---|---|---|
| Alexander | 11014 | Alexander | yes |
| Americano | 15941 | Americano | yes |
| Angel Face | 11034 | Angel Face | yes |
| Aviation | 17180 | Aviation | yes |
| Bellini | 17195 | Bellini | yes |
| Between the Sheets | 17184 | Between The Sheets | yes |
| Black Russian | 11102 | Black Russian | yes |
| Bloody Mary | 11113 | Bloody Mary | yes |
| Boulevardier | 17251 | Boulevardier | no |
| Bramble | 17210 | Bramble | yes |
| Caipirinha | 11202 | Caipirinha | yes |
| Casino | 17185 | Casino | yes |
| Clover Club | 17186 | Clover Club | yes |
| Cosmopolitan | 17196 | Cosmopolitan | yes |
| Cuba Libre | 11288 | Cuba Libre | yes |
| Daiquiri | 11006 | Daiquiri | yes |
| Dry Martini | 11005 | Dry Martini | yes |
| Espresso Martini | 17212 | Espresso Martini | yes |
| French 75 | 17197 | French 75 | yes |
| Gin Fizz | 11410 | Gin Fizz | yes |
| Grasshopper | 17200 | Grasshopper | yes |
| Harvey Wallbanger | 11462 | Harvey Wallbanger | yes |
| Irish Coffee | 13971 | Irish Coffee | yes |
| John Collins | 11580 | John Collins | yes |
| Kir | 17203 | Kir | yes |
| Last Word | 17247 | The Last Word | no |
| Long Island Iced Tea | 17204 | Long Island Iced Tea | yes |
| Mai Tai | 11690 | Mai Tai | yes |
| Manhattan | 11008 | Manhattan | yes |
| Margarita | 11007 | Margarita | yes |
| Mary Pickford | 17188 | Mary Pickford | yes |
| Mimosa | 17205 | Mimosa | yes |
| Mint Julep | 17206 | Mint Julep | yes |
| Mojito | 11000 | Mojito | yes |
| Monkey Gland | 17189 | Monkey Gland | yes |
| Moscow Mule | 11009 | Moscow Mule | yes |
| Negroni | 11003 | Negroni | yes |
| Old Cuban | 178371 | Old Cuban | no |
| Old Fashioned | 11001 | Old Fashioned | yes |
| Paloma | 17253 | Paloma | no |
| Paradise | 17190 | Paradise | yes |
| Penicillin | 17829 | Penicillin | no |
| Pina Colada | 17207 | Pina Colada | yes |
| Pisco Sour | 13214 | Pisco Sour | yes |
| Planter's Punch | 17191 | Planter's Punch | see note 1 |
| Porto Flip | 17192 | Porto flip | yes |
| Ramos Fizz | 178367 | Ramos Gin Fizz | no (name differs, see note 2) |
| Rusty Nail | 12101 | Rusty Nail | yes |
| Sazerac | 12127 | Sazerac | yes |
| Screwdriver | 12162 | Screwdriver | yes |
| Sea Breeze | 13377 | Sea breeze | yes |
| Sex on the Beach | 12754 | Sex on the Beach | yes |
| Sidecar | 12196 | Sidecar | yes |
| Singapore Sling | 12214 | Singapore Sling | yes |
| Stinger | 17193 | Stinger | yes |
| Tequila Sunrise | 13621 | Tequila Sunrise | yes |
| Tom Collins | 12402 | Tom Collins | no |
| Tuxedo | 12420 | Tuxedo Cocktail | yes |
| Whiskey Sour | 11004 | Whiskey Sour | yes |
| White Lady | 17194 | White Lady | yes |
| White Russian | 12528 | White Russian | no |

## Decisions (D8 follow-up, 2026-11-28)

* **Dropped, no TheCocktailDB record:** Brandy Crusta, Hanky Panky, Vieux Carre (Vieux Carré). Never invent a recipe for them.
* **Martinez = 17256 ("Martinez 2").** Why: TheCocktailDB has two records, `17256` "Martinez 2" and `11720` "Martinez Cocktail". Live check on 2026-11-29: 17256 lists Gin, Sweet Vermouth, Maraschino Liqueur and Angostura Bitters, which is the ingredient set of the IBA Martinez; 11720 lists Gin, Dry Vermouth, Triple sec, Orange bitters and a cherry, an older variant. Neither record carries `strIBA` or an `IBA` tag, so the IBA status of this pick rests on this judgement, not on the flag.
* **Renames (our name differs from the record's):** "Last Word" is stored as "The Last Word" (17247); "Tuxedo" as "Tuxedo Cocktail" (12420); "Ramos Fizz" as "Ramos Gin Fizz" (178367). Lou's file already uses "The Last Word" and "Tuxedo Cocktail"; the table below keeps the older display names in the first column.

## Not found: dropped, never invent

| Our name | Result |
|---|---|
| Brandy Crusta | No record (`s=Brandy Crusta`, `s=Crusta`). |
| Hanky Panky | No record (`s=Hanky Panky`, `s=Hanky`). |
| Vieux Carre | No record (`s=Vieux Carre`, `s=Vieux Carré`, `s=Vieux`). |

## Notes

1. Planter's Punch: `s=Planter's Punch` (straight apostrophe) returned nothing, but `s=Planter` finds `17191` "Planter's Punch" and `178368` "Planter’s Punch" (curly apostrophe, a second record). Use 17191. Search by a short word when a name has an apostrophe.
2. Ramos Fizz is stored as "Ramos Gin Fizz" (178367). The IBA calls the drink Ramos Fizz.
3. Other ids seen: Martini 11728 (not Dry Martini), Dirty Martini 17181, Tommy's Margarita 17216, Aperol Spritz 178325, Gin Sour 11417, Mississippi Planters Punch 11786 (a different drink).
4. Search is substring-based: `s=Alexander` also returns Brandy Alexander. Match the id, not the first result.
