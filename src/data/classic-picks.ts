// IBA classics as an explicit name -> TheCocktailDB idDrink table (D8 follow-up). Looked up by id only; never search by name.
// Ids were recorded live on 2026-11-28 (docs/notes/classic-picks-ids.md). Dropped because TheCocktailDB has no record:
// Brandy Crusta, Hanky Panky, Vieux Carre. Martinez is 17256 (the lead's pick); Ramos Fizz is stored upstream as "Ramos Gin Fizz".
// Re-check IBA membership against https://iba-world.com/cocktails/all-cocktails/ when it is reachable.
export interface ClassicPick { readonly name: string; readonly id: string }

export const IBA_CLASSICS: readonly ClassicPick[] = [
  { name: "Alexander", id: "11014" },
  { name: "Americano", id: "15941" },
  { name: "Angel Face", id: "11034" },
  { name: "Aviation", id: "17180" },
  { name: "Bellini", id: "17195" },
  { name: "Between the Sheets", id: "17184" },
  { name: "Black Russian", id: "11102" },
  { name: "Bloody Mary", id: "11113" },
  { name: "Boulevardier", id: "17251" },
  { name: "Bramble", id: "17210" },
  { name: "Caipirinha", id: "11202" },
  { name: "Casino", id: "17185" },
  { name: "Clover Club", id: "17186" },
  { name: "Cosmopolitan", id: "17196" },
  { name: "Cuba Libre", id: "11288" },
  { name: "Daiquiri", id: "11006" },
  { name: "Dry Martini", id: "11005" },
  { name: "Espresso Martini", id: "17212" },
  { name: "French 75", id: "17197" },
  { name: "Gin Fizz", id: "11410" },
  { name: "Grasshopper", id: "17200" },
  { name: "Harvey Wallbanger", id: "11462" },
  { name: "Irish Coffee", id: "13971" },
  { name: "John Collins", id: "11580" },
  { name: "Kir", id: "17203" },
  { name: "The Last Word", id: "17247" },
  { name: "Long Island Iced Tea", id: "17204" },
  { name: "Mai Tai", id: "11690" },
  { name: "Manhattan", id: "11008" },
  { name: "Margarita", id: "11007" },
  { name: "Mary Pickford", id: "17188" },
  { name: "Mimosa", id: "17205" },
  { name: "Mint Julep", id: "17206" },
  { name: "Mojito", id: "11000" },
  { name: "Monkey Gland", id: "17189" },
  { name: "Moscow Mule", id: "11009" },
  { name: "Negroni", id: "11003" },
  { name: "Old Cuban", id: "178371" },
  { name: "Old Fashioned", id: "11001" },
  { name: "Paloma", id: "17253" },
  { name: "Paradise", id: "17190" },
  { name: "Penicillin", id: "17829" },
  { name: "Pina Colada", id: "17207" },
  { name: "Pisco Sour", id: "13214" },
  { name: "Planter's Punch", id: "17191" },
  { name: "Porto Flip", id: "17192" },
  { name: "Ramos Fizz", id: "178367" },
  { name: "Rusty Nail", id: "12101" },
  { name: "Sazerac", id: "12127" },
  { name: "Screwdriver", id: "12162" },
  { name: "Sea Breeze", id: "13377" },
  { name: "Sex on the Beach", id: "12754" },
  { name: "Sidecar", id: "12196" },
  { name: "Singapore Sling", id: "12214" },
  { name: "Stinger", id: "17193" },
  { name: "Tequila Sunrise", id: "13621" },
  { name: "Tom Collins", id: "12402" },
  { name: "Tuxedo Cocktail", id: "12420" },
  { name: "Whiskey Sour", id: "11004" },
  { name: "White Lady", id: "17194" },
  { name: "White Russian", id: "12528" },
  { name: "Martinez", id: "17256" },
];

export const DEFAULT_PICK_COUNT = 5;
const MS_PER_DAY = 86_400_000;

/** Whole days since 1970-01-01 in UTC (the epoch is UTC, so this never depends on the device time zone). */
export function dayNumber(date: Date): number {
  return Math.floor(date.getTime() / MS_PER_DAY);
}

/**
 * Deterministic daily rotation of ids: `count` consecutive entries, advancing by `count` each UTC day, wrapping around.
 * A count above the list length returns the whole list once (no duplicates).
 */
export function classicPicksFor(date: Date, count: number = DEFAULT_PICK_COUNT, list: readonly ClassicPick[] = IBA_CLASSICS): string[] {
  const n = list.length;
  if (n === 0 || !(count > 0)) return [];
  const k = Math.min(Math.floor(count), n);
  const start = (((dayNumber(date) * k) % n) + n) % n;
  return Array.from({ length: k }, (_, i) => (list[(start + i) % n] as ClassicPick).id);
}
