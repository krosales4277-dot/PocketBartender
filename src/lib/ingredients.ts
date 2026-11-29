// Ingredient knowledge: canonical names, synonyms, implications, stand-ins and garnish names (mixology-and-pairing skill).
// Pure data plus two tiny helpers. match.ts re-exports `canonical` and `expandBar`. Every SYNONYMS entry has a ranking test in tests/unit/ingredients.test.ts.

export const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, " ");

/** Brand, spelling and form -> TheCocktailDB name. Keys are lower case. Applied to My bar and to recipe lines. */
export const SYNONYMS: Readonly<Record<string, string>> = {
  tanqueray: "gin", bombay: "gin", "london dry gin": "gin",
  bacardi: "light rum", "white rum": "light rum",
  cointreau: "triple sec", "orange liqueur": "triple sec",
  coke: "coca-cola", cola: "coca-cola",
  limes: "lime", lemons: "lemon", oranges: "orange",
  "fresh limes": "lime", "simple syrup": "sugar syrup",
  whisky: "whiskey", "scotch whisky": "scotch", "bourbon whiskey": "bourbon",
  "club soda": "soda water", seltzer: "soda water",
  cherries: "cherry", olives: "olive", "mint leaves": "mint",
  "egg whites": "egg white",
  "white vermouth": "dry vermouth", "red vermouth": "sweet vermouth",
  tonic: "tonic water",
  "ginger-beer": "ginger beer", gingerbeer: "ginger beer", "ginger beer (non alcoholic)": "ginger beer",
  angostura: "angostura bitters",
  "cane sugar": "sugar", "caster sugar": "sugar", "castor sugar": "sugar",
};

/** A whole fruit or a staple on the bar implies these ingredient names. */
export const IMPLIES: Readonly<Record<string, readonly string[]>> = {
  lime: ["lime juice", "lime peel"], lemon: ["lemon juice", "lemon peel"], orange: ["orange juice", "orange peel"],
  sugar: ["sugar syrup", "powdered sugar"],
};

/** Category stand-ins: recipe ingredient -> acceptable things on the bar. Allowed, penalised, always shown. */
export const STAND_INS: Readonly<Record<string, readonly string[]>> = {
  "blended whiskey": ["bourbon", "rye whiskey", "whiskey"],
  whiskey: ["bourbon", "blended whiskey", "rye whiskey"],
  "light rum": ["rum", "dark rum"],
  rum: ["light rum", "dark rum"],
};

/** Garnish-like names: never required. */
export const ALWAYS_OPTIONAL: ReadonlySet<string> = new Set(["salt", "cherry", "maraschino cherry", "olive", "mint", "nutmeg", "cinnamon", "cinnamon stick", "orange peel", "lemon peel", "lime peel", "orange spiral", "lemon twist", "orange twist"]);

export function canonical(name: string): string {
  const n = norm(name);
  return SYNONYMS[n] ?? n;
}

/** Expand My bar names: synonyms, then implications (a lime gives lime juice). */
export function expandBar(bar: readonly string[]): Set<string> {
  const have = new Set<string>();
  for (const b of bar) {
    const c = canonical(b);
    have.add(c);
    for (const x of IMPLIES[c] ?? []) have.add(x);
  }
  return have;
}
