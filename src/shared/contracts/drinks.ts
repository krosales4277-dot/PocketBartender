// /api/drinks/* contracts (public, cached, rate-limit rule 2; D8 #4, #5). Data comes only from
// TheCocktailDB: functions map fields, they never fill gaps. No popularity numbers anywhere (D8 #1).
// One function serves every /api/drinks/* path so the Free plan's single rule covers them all.
import { z } from "zod";
import { DrinkId, Day, Version } from "./common";

const COCKTAILDB_IMAGE = /^https:\/\/www\.thecocktaildb\.com\/images\//;
const COCKTAILDB_PAGE = /^https:\/\/www\.thecocktaildb\.com\//;

export const Ingredient = z.object({
  /** TheCocktailDB ingredient name, trimmed, as given upstream. */
  name: z.string().min(1).max(80),
  /** Upstream measure, trimmed; null when TheCocktailDB has none. Never invented. */
  measure: z.string().max(80).nullable(),
});

/** A full recipe as TheCocktailDB gives it (English fields only), enough to score and render offline. */
export const Recipe = z.object({
  id: DrinkId,
  name: z.string().min(1).max(120),
  category: z.string().max(80).nullable(),
  /** Upstream `strAlcoholic`, e.g. "Alcoholic", "Non alcoholic", "Optional alcohol". */
  alcoholic: z.string().max(40).nullable(),
  /** Upstream `strIBA`, e.g. "Contemporary Classics"; null if not an IBA drink. */
  iba: z.string().max(80).nullable(),
  glass: z.string().max(80).nullable(),
  instructions: z.string().max(4000),
  /** TheCocktailDB image URL, must start with https://www.thecocktaildb.com/images/ (CSP img-src allows only that host). */
  image: z.string().regex(COCKTAILDB_IMAGE).nullable(),
  ingredients: z.array(Ingredient).max(15),
  /** Upstream `strTags` split on commas and trimmed (e.g. ["IBA", "ContemporaryClassic"]); [] when none.
   *  Kept so a drink tagged "IBA" without `strIBA` still gets the IBA bonus (docs/notes/scoring.md). */
  tags: z.array(z.string().min(1).max(40)).max(20).default([]),
  /** Attribution link to the drink on TheCocktailDB. */
  source: z.string().regex(COCKTAILDB_PAGE),
});
export type Recipe = z.infer<typeof Recipe>;
/** What a function builds before parsing (tags may be omitted and default to []). */
export type RecipeInput = z.input<typeof Recipe>;

// ---- GET /api/drinks/picks -----------------------------------------------------------------------
/**
 * "popular" only with a Premium key (popular.php); otherwise "classic" = IBA classics looked up by id
 * (docs/notes/classic-picks-ids.md), rotated by `day` = dayOf(now) in UTC. No counts or ranks: D8 #1.
 */
export const PicksResponse = z.object({
  version: Version,
  kind: z.enum(["popular", "classic"]),
  day: Day,
  drinks: z.array(Recipe).max(20),
});
export type PicksResponse = z.infer<typeof PicksResponse>;

// ---- GET /api/drinks/lookup?id=11007 -------------------------------------------------------------
export const LookupQuery = z.object({ id: DrinkId }).strict();
export type LookupQuery = z.infer<typeof LookupQuery>;
/** Not found is 404 `not_found`, never an empty or made-up recipe. */
export const LookupResponse = z.object({ version: Version, drink: Recipe });
export type LookupResponse = z.infer<typeof LookupResponse>;

// ---- GET /api/drinks/candidates?i=gin&i=lime+juice -----------------------------------------------
export const MAX_CANDIDATE_INGREDIENTS = 12;
export const MAX_CANDIDATES = 25;

const IngredientName = z.string().trim().toLowerCase().min(1).max(60).regex(/^[\p{L}\p{N} '&.-]+$/u);
export const CandidatesQuery = z.object({
  i: z.array(IngredientName).min(1).max(MAX_CANDIDATE_INGREDIENTS),
}).strict();
export type CandidatesQuery = z.infer<typeof CandidatesQuery>;
/** Full records so the browser can score them (scoring runs in the browser, src/lib/match.ts). */
export const CandidatesResponse = z.object({
  version: Version,
  drinks: z.array(Recipe).max(MAX_CANDIDATES),
});
export type CandidatesResponse = z.infer<typeof CandidatesResponse>;

/** Canonical ingredient list: trimmed, lower-case, de-duplicated, sorted. Same list → same URL → cache hit. */
export function normaliseIngredients(names: readonly string[]): string[] {
  const set = new Set(names.map((n) => n.trim().toLowerCase().replace(/\s+/g, " ")).filter((n) => n.length > 0));
  return [...set].sort();
}

/** Browser: build the query string. */
export function candidatesSearch(names: readonly string[]): string {
  const sp = new URLSearchParams();
  for (const n of normaliseIngredients(names)) sp.append("i", n);
  return sp.toString();
}

/** Function: read the query (unknown keys are rejected by the strict schema). */
export function candidatesQueryFrom(sp: URLSearchParams): unknown {
  const out: Record<string, string[]> = {};
  for (const [k, v] of sp) (out[k] ??= []).push(v);
  return out;
}

/** Adapter for the scoring module, which reads TheCocktailDB's flat field names. */
export function toDrinkRecord(r: Recipe): Record<string, string | null> {
  const rec: Record<string, string | null> = {
    idDrink: r.id, strDrink: r.name, strCategory: r.category, strAlcoholic: r.alcoholic,
    strIBA: r.iba, strGlass: r.glass, strInstructions: r.instructions, strDrinkThumb: r.image,
    strTags: r.tags.length > 0 ? r.tags.join(",") : null,
  };
  r.ingredients.forEach((ing, i) => {
    rec[`strIngredient${i + 1}`] = ing.name;
    rec[`strMeasure${i + 1}`] = ing.measure;
  });
  return rec;
}

/** Function: upstream `strTags` ("IBA,ContemporaryClassic") → Recipe.tags. Drops empty or over-long tags, keeps ≤ 20. */
export function tagsFrom(strTags: string | null | undefined): string[] {
  if (!strTags) return [];
  const out: string[] = [];
  for (const t of strTags.split(",")) {
    const tag = t.trim();
    if (tag.length > 0 && tag.length <= 40 && !out.includes(tag)) out.push(tag);
    if (out.length === 20) break;
  }
  return out;
}
