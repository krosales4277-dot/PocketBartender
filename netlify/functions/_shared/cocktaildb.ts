// TheCocktailDB client for Netlify Functions. Server-side only: the key never reaches the browser or logs.
// Notes: knowledge/api-integration-expert/docs/thecocktaildb-api.md
import { z } from "zod";

export const ATTRIBUTION = "Recipe data and imagery: TheCocktailDB";
const BASE = "https://www.thecocktaildb.com/api/json/v1";
const MAX_RETRIES = 2;
const MAX_RETRY_DELAY_MS = 3000;

export type Ingredient = { name: string; measure: string | null };
export type DrinkSummary = { id: string; name: string; thumb: string | null; url: string };
export type Recipe = DrinkSummary & {
  category: string | null;
  alcoholic: string | null;
  glass: string | null;
  instructions: string;
  tags: string[];
  iba: boolean;
  ibaCategory: string | null;
  ingredients: Ingredient[];
  attribution: string;
};

export class CocktailDbError extends Error {
  constructor(public readonly code: "upstream_unavailable" | "bad_shape" | "premium_required", message: string) {
    super(message);
    this.name = "CocktailDbError";
  }
}

const nstr = z.string().nullable().optional();
// Unknown keys (strInstructionsES, strInstructionsZH-HANS, ...) are allowed on purpose.
const RawDrink = z.object({ idDrink: z.string().min(1), strDrink: z.string().min(1) }).passthrough();
const RawSummary = z
  .object({ idDrink: z.string().min(1), strDrink: z.string().min(1), strDrinkThumb: nstr })
  .passthrough();
// `drinks` is an array, null, or a message string such as "no data found": all but an array mean "nothing".
const rows = <T extends z.ZodTypeAny>(row: T) =>
  z.object({ drinks: z.union([z.array(row), z.null(), z.string()]) }).passthrough();

export const isPremiumKey = (key: string | undefined): boolean => {
  const k = key?.trim();
  return !!k && k !== "1";
};

const clean = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t === "" ? null : t;
};

export const drinkUrl = (id: string) => `https://www.thecocktaildb.com/drink/${encodeURIComponent(id)}`;

export function toSummary(raw: z.infer<typeof RawSummary>): DrinkSummary {
  return { id: raw.idDrink, name: raw.strDrink.trim(), thumb: clean(raw["strDrinkThumb"]), url: drinkUrl(raw.idDrink) };
}

/** Pair strIngredientN with strMeasureN in order; skip empty names; blank/null measures become null. */
export function pairIngredients(raw: Record<string, unknown>): Ingredient[] {
  const out: Ingredient[] = [];
  for (let i = 1; i <= 15; i++) {
    const name = clean(raw[`strIngredient${i}`]);
    if (!name) continue;
    out.push({ name, measure: clean(raw[`strMeasure${i}`]) });
  }
  return out;
}

export function toRecipe(raw: z.infer<typeof RawDrink>): Recipe {
  const tags = (clean(raw["strTags"]) ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  const ibaCategory = clean(raw["strIBA"]);
  return {
    id: raw.idDrink,
    name: raw.strDrink.trim(),
    thumb: clean(raw["strDrinkThumb"]),
    url: drinkUrl(raw.idDrink),
    category: clean(raw["strCategory"]),
    alcoholic: clean(raw["strAlcoholic"]),
    glass: clean(raw["strGlass"]),
    instructions: clean(raw["strInstructions"]) ?? "",
    tags,
    iba: ibaCategory !== null || tags.includes("IBA"), // strIBA can be null on IBA drinks
    ibaCategory,
    ingredients: pairIngredients(raw),
    attribution: ATTRIBUTION,
  };
}

export type ClientOptions = {
  apiKey?: string | undefined;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
};

export function createCocktailDbClient(opts: ClientOptions = {}) {
  const key = opts.apiKey?.trim() || "1";
  const premium = isPremiumKey(key);
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const timeoutMs = opts.timeoutMs ?? 8000;

  async function getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const url = `${BASE}/${encodeURIComponent(key)}/${path}?${new URLSearchParams(params).toString()}`;
    for (let attempt = 0; ; attempt++) {
      let retryAfterMs = 0;
      try {
        const res = await doFetch(url, {
          headers: { Accept: "application/json", "User-Agent": "PocketBartender/1.0" },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.ok) {
          try {
            return await res.json();
          } catch {
            throw new CocktailDbError("bad_shape", "TheCocktailDB returned a response we could not read.");
          }
        }
        if (res.status !== 429 && res.status < 500) {
          throw new CocktailDbError("upstream_unavailable", `TheCocktailDB answered ${res.status}.`); // never retry 4xx
        }
        const ra = Number(res.headers.get("retry-after"));
        retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0;
      } catch (e) {
        if (e instanceof CocktailDbError) throw e;
        // network error or timeout: fall through to retry
      }
      if (attempt >= MAX_RETRIES) {
        throw new CocktailDbError("upstream_unavailable", "TheCocktailDB is not reachable right now.");
      }
      const backoff = Math.min(MAX_RETRY_DELAY_MS, Math.max(retryAfterMs, 300 * 2 ** attempt + Math.random() * 200));
      await sleep(backoff);
    }
  }

  async function parseRows<T extends z.ZodTypeAny>(path: string, params: Record<string, string>, row: T) {
    const json = await getJson(path, params);
    const parsed = rows(row).safeParse(json);
    if (!parsed.success) throw new CocktailDbError("bad_shape", "TheCocktailDB returned an unexpected shape.");
    return Array.isArray(parsed.data.drinks) ? (parsed.data.drinks as z.infer<T>[]) : [];
  }

  const requirePremium = () => {
    if (!premium) throw new CocktailDbError("premium_required", "This endpoint needs a Premium key.");
  };

  return {
    premium,
    /** Full recipe by id; null when not found. Always use this before showing or claiming a recipe. */
    async lookup(id: string): Promise<Recipe | null> {
      const [d] = await parseRows("lookup.php", { i: id }, RawDrink);
      return d ? toRecipe(d) : null;
    },
    async search(name: string): Promise<Recipe[]> {
      return (await parseRows("search.php", { s: name }, RawDrink)).map(toRecipe);
    },
    /** Single-ingredient filter (free). Summaries only: do not treat as proof the user can make the drink. */
    async filterByIngredient(ingredient: string): Promise<DrinkSummary[]> {
      return (await parseRows("filter.php", { i: ingredient }, RawSummary)).map(toSummary);
    },
    /** Premium multi-ingredient filter. */
    async filterByIngredients(ingredients: string[]): Promise<DrinkSummary[]> {
      requirePremium();
      return (await parseRows("filter.php", { i: ingredients.join(",") }, RawSummary)).map(toSummary);
    },
    /** Premium popular list (summaries). */
    async popular(): Promise<DrinkSummary[]> {
      requirePremium();
      return (await parseRows("popular.php", {}, RawSummary)).map(toSummary);
    },
  };
}
