// Allergen keywords for the "TheCocktailDB is a recipe source, not an allergen guide" notice (responsible-drinking-content).
// This only decides whether to SHOW the notice. It never says a drink is safe: no match does not mean allergen-free.
export type Allergen = "dairy" | "egg" | "nuts" | "fish";

/** Whole-word, case-insensitive keywords matched against one ingredient name. Err on the side of showing the notice. */
export const ALLERGEN_KEYWORDS: Record<Allergen, readonly string[]> = {
  dairy: ["milk", "cream", "half-and-half", "half and half", "butter", "cheese", "yogurt", "yoghurt", "baileys", "irish cream", "eggnog", "advocaat"],
  egg: ["egg", "eggs", "egg white", "egg yolk", "eggnog", "advocaat"],
  nuts: ["almond", "amaretto", "orgeat", "hazelnut", "frangelico", "walnut", "pecan", "pistachio", "cashew", "macadamia", "nocino", "peanut", "peanuts"],
  fish: ["worcestershire", "anchovy", "anchovies"],
};

/** Names that contain a dairy keyword but are plant-based or unrelated (for example coconut milk, cream soda). */
const NOT_DAIRY: readonly string[] = ["coconut milk", "almond milk", "oat milk", "soy milk", "rice milk", "cream of coconut", "coconut cream", "cream soda"];

export const ALLERGEN_ORDER: readonly Allergen[] = ["dairy", "egg", "nuts", "fish"];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wholeWord = (kw: string) => new RegExp(`(^|[^a-z0-9])${escape(kw)}($|[^a-z0-9])`, "i");
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

export function allergensForName(name: string): Allergen[] {
  const n = norm(name);
  if (!n) return [];
  const exceptionHit = NOT_DAIRY.some((x) => wholeWord(x).test(n));
  return ALLERGEN_ORDER.filter((a) => {
    if (a === "dairy" && exceptionHit) return false;
    return ALLERGEN_KEYWORDS[a].some((kw) => wholeWord(kw).test(n));
  });
}

/** Allergen groups found across a recipe's ingredient names, in a fixed order. Empty list: no notice needed by these rules. */
export function allergensFor(ingredientNames: readonly string[]): Allergen[] {
  const found = new Set<Allergen>();
  for (const name of ingredientNames) for (const a of allergensForName(name)) found.add(a);
  return ALLERGEN_ORDER.filter((a) => found.has(a));
}
