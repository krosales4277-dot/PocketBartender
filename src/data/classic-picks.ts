// IBA official cocktail NAMES (International Bartenders Association list: Unforgettables, Contemporary Classics, New Era).
// Names only: Felix maps each to a real TheCocktailDB idDrink; names with no TheCocktailDB record are simply skipped.
// Written from the IBA list as known to the team; re-check against https://iba-world.com/cocktails/all-cocktails/ (not reachable from this session).
export const IBA_CLASSIC_NAMES: readonly string[] = [
  // The Unforgettables
  "Alexander", "Americano", "Angel Face", "Aviation", "Between the Sheets", "Boulevardier", "Brandy Crusta", "Casino", "Clover Club",
  "Daiquiri", "Dry Martini", "Gin Fizz", "Hanky Panky", "John Collins", "Last Word", "Manhattan", "Martinez", "Mary Pickford",
  "Monkey Gland", "Negroni", "Old Fashioned", "Paradise", "Planter's Punch", "Porto Flip", "Ramos Fizz", "Rusty Nail", "Sazerac",
  "Sidecar", "Stinger", "Tuxedo", "Vieux Carre", "Whiskey Sour", "White Lady",
  // Contemporary Classics
  "Bellini", "Black Russian", "Bloody Mary", "Caipirinha", "Cosmopolitan", "Cuba Libre", "French 75", "Grasshopper", "Harvey Wallbanger",
  "Irish Coffee", "Kir", "Long Island Iced Tea", "Mai Tai", "Margarita", "Mimosa", "Mint Julep", "Mojito", "Moscow Mule", "Pina Colada",
  "Pisco Sour", "Screwdriver", "Sea Breeze", "Sex on the Beach", "Singapore Sling", "Tequila Sunrise", "Tom Collins", "White Russian",
  // New Era Drinks
  "Espresso Martini", "Paloma", "Bramble", "Penicillin", "Old Cuban",
];

export const DEFAULT_PICK_COUNT = 5;

/** Whole days since 1970-01-01 in UTC: the same date gives the same rotation on every device. */
export function dayNumber(date: Date): number {
  return Math.floor(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) / 86_400_000);
}

/** Deterministic daily rotation: `count` consecutive names, advancing by `count` each day, wrapping around. */
export function classicPicksFor(date: Date, count: number = DEFAULT_PICK_COUNT, names: readonly string[] = IBA_CLASSIC_NAMES): string[] {
  const n = names.length;
  if (n === 0 || count <= 0) return [];
  const k = Math.min(count, n);
  const start = (((dayNumber(date) * k) % n) + n) % n;
  return Array.from({ length: k }, (_, i) => names[(start + i) % n] as string);
}
