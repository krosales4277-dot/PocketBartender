// TheCocktailDB client for Netlify Functions. Server-side only: the key never reaches the browser or logs.
// Notes: knowledge/api-integration-expert/docs/thecocktaildb-api.md
// Output type is the shared contract `Recipe` (src/shared/contracts/drinks.ts); raw upstream fields stop here.
import { z } from "zod";
import type { ErrorCode } from "../../../src/shared/contracts/errors";
import { tagsFrom, type Recipe } from "../../../src/shared/contracts/drinks";

const BASE = "https://www.thecocktaildb.com/api/json/v1";
const IMAGE_PREFIX = "https://www.thecocktaildb.com/images/";

// Time budget per client call (Vera F1 / Ines): public routes must answer well inside Netlify's limit.
const DEFAULT_DEADLINE_MS = 10_000; // whole call, all attempts included
const DEFAULT_ATTEMPT_TIMEOUT_MS = 4_000;
const DEFAULT_RETRIES = 1;
const MIN_REMAINING_FOR_RETRY_MS = 3_000; // fewer than this left: do not start another attempt
const MAX_RETRY_DELAY_MS = 3_000; // cap for both our backoff and an upstream Retry-After
const MIN_ATTEMPT_MS = 1_000; // a retry that would get less than this is pointless

// Size and shape limits on upstream data (Vera F2/F3).
const MAX_BODY_CHARS = 1_000_000;
const MAX_SLOTS = 15;
const MAX_NAME = 200;
const MAX_INSTRUCTIONS = 5_000;
const MAX_PART = 100; // ingredient or measure
const DRINK_ID = /^\d{1,10}$/;
const SAFE_QUERY = /^[\p{L}\p{N} '&.-]{1,64}$/u;

/** Internal codes. Map to the browser-facing contract codes with `toApiErrorCode`. */
export type CocktailDbErrorCode = "unavailable" | "timeout" | "bad_shape" | "bad_input" | "premium_required";

export class CocktailDbError extends Error {
  constructor(public readonly code: CocktailDbErrorCode, message: string) {
    super(message);
    this.name = "CocktailDbError";
  }
}

/** Contract error code (ERROR_STATUS) for an internal code. `premium_required` is a server config problem and never reaches the browser as such. */
export function toApiErrorCode(code: CocktailDbErrorCode): ErrorCode {
  switch (code) {
    case "timeout":
      return "upstream_timeout";
    case "bad_input":
      return "bad_request";
    case "bad_shape":
    case "unavailable":
    case "premium_required":
      return "upstream_unavailable";
  }
}

export type DrinkSummary = { id: string; name: string; thumb: string | null; url: string };

const lim = (max: number) => z.string().max(max).nullable().optional();
const RowShape = {
  idDrink: z.string().regex(DRINK_ID),
  strDrink: z.string().min(1).max(MAX_NAME),
  strCategory: lim(80),
  strAlcoholic: lim(40),
  strIBA: lim(80),
  strGlass: lim(80),
  strInstructions: lim(MAX_INSTRUCTIONS),
  strTags: lim(500),
  strDrinkThumb: lim(500),
};
for (let i = 1; i <= MAX_SLOTS; i++) {
  (RowShape as Record<string, z.ZodTypeAny>)[`strIngredient${i}`] = lim(MAX_PART);
  (RowShape as Record<string, z.ZodTypeAny>)[`strMeasure${i}`] = lim(MAX_PART);
}
// Unknown keys (strInstructionsES, strInstructionsZH-HANS, ...) are allowed on purpose and ignored by toRecipe.
// More than 15 filled ingredient slots would not fit the contract: reject rather than drop silently.
const RawDrink = z.object(RowShape).passthrough().superRefine((row, ctx) => {
  for (const [k, v] of Object.entries(row)) {
    const m = /^strIngredient(\d+)$/.exec(k);
    if (m && Number(m[1]) > MAX_SLOTS && typeof v === "string" && v.trim() !== "") {
      ctx.addIssue({ code: "custom", message: "too many ingredient slots" });
    }
  }
});
const RawSummary = z
  .object({ idDrink: z.string().regex(DRINK_ID), strDrink: z.string().min(1).max(MAX_NAME), strDrinkThumb: lim(500) })
  .passthrough();
type RawDrink = z.infer<typeof RawDrink>;
type RawSummary = z.infer<typeof RawSummary>;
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

/** Only TheCocktailDB's own image host passes (CSP img-src and the contract regex); anything else becomes null. */
const imageUrl = (v: unknown): string | null => {
  const s = clean(v);
  return s !== null && s.startsWith(IMAGE_PREFIX) ? s : null;
};

export const drinkUrl = (id: string) => `https://www.thecocktaildb.com/drink/${encodeURIComponent(id)}`;

export function toSummary(raw: RawSummary): DrinkSummary {
  return { id: raw.idDrink, name: raw.strDrink.trim(), thumb: imageUrl(raw["strDrinkThumb"]), url: drinkUrl(raw.idDrink) };
}

/** Pair strIngredientN with strMeasureN in order; skip empty names; blank/null measures become null. */
export function pairIngredients(raw: Record<string, unknown>): Recipe["ingredients"] {
  const out: Recipe["ingredients"] = [];
  for (let i = 1; i <= MAX_SLOTS; i++) {
    const name = clean(raw[`strIngredient${i}`]);
    if (!name) continue;
    out.push({ name, measure: clean(raw[`strMeasure${i}`]) });
  }
  return out;
}

/** Raw TheCocktailDB row to the contract `Recipe`. Reads English fields only; translated keys are ignored. Attribution is a UI constant, not a field. */
export function toRecipe(raw: RawDrink): Recipe {
  return {
    id: raw.idDrink,
    name: raw.strDrink.trim(),
    category: clean(raw["strCategory"]),
    alcoholic: clean(raw["strAlcoholic"]),
    iba: clean(raw["strIBA"]), // can be null on IBA drinks; tags carry the "IBA" tag then
    glass: clean(raw["strGlass"]),
    instructions: clean(raw["strInstructions"]) ?? "",
    image: imageUrl(raw["strDrinkThumb"]),
    ingredients: pairIngredients(raw),
    tags: tagsFrom(clean(raw["strTags"])),
    source: drinkUrl(raw.idDrink),
  };
}

export type ClientOptions = {
  apiKey?: string | undefined;
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  /** Clock in ms (tests inject a fake one). */
  now?: () => number;
  /** Whole client call, retries included. Default 10 s. */
  deadlineMs?: number;
  /** One attempt. Default 4 s. */
  attemptTimeoutMs?: number;
  /** Retries after the first attempt, only for network errors, 429 and 5xx. Default 1. */
  retries?: number;
};

const isTimeout = (e: unknown) => e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");

export function createCocktailDbClient(opts: ClientOptions = {}) {
  const key = opts.apiKey?.trim() || "1";
  const premium = isPremiumKey(key);
  const doFetch = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = opts.now ?? Date.now;
  const deadlineMs = opts.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const attemptTimeoutMs = opts.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS;
  const retries = opts.retries ?? DEFAULT_RETRIES;

  async function getJson(path: string, params: Record<string, string>): Promise<unknown> {
    const url = `${BASE}/${encodeURIComponent(key)}/${path}?${new URLSearchParams(params).toString()}`;
    const deadline = now() + deadlineMs;
    let lastKind: "timeout" | "unavailable" = "unavailable";
    for (let attempt = 0; ; attempt++) {
      let retryAfterMs = 0;
      try {
        const res = await doFetch(url, {
          headers: { Accept: "application/json", "User-Agent": "PocketBartender/1.0" },
          signal: AbortSignal.timeout(Math.max(MIN_ATTEMPT_MS, Math.min(attemptTimeoutMs, deadline - now()))),
        });
        if (res.ok) {
          const declared = Number(res.headers.get("content-length"));
          if (Number.isFinite(declared) && declared > MAX_BODY_CHARS) {
            throw new CocktailDbError("bad_shape", "TheCocktailDB returned too much data.");
          }
          const text = await res.text();
          if (text.length > MAX_BODY_CHARS) throw new CocktailDbError("bad_shape", "TheCocktailDB returned too much data.");
          try {
            return JSON.parse(text) as unknown;
          } catch {
            throw new CocktailDbError("bad_shape", "TheCocktailDB returned a response we could not read.");
          }
        }
        if (res.status !== 429 && res.status < 500) {
          throw new CocktailDbError("unavailable", `TheCocktailDB answered ${res.status}.`); // never retry 4xx
        }
        lastKind = "unavailable";
        const ra = Number(res.headers.get("retry-after")); // seconds; HTTP-date form is ignored
        retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0;
      } catch (e) {
        if (e instanceof CocktailDbError) throw e;
        lastKind = isTimeout(e) ? "timeout" : "unavailable"; // network error or timeout: maybe retry
      }
      const giveUp = () =>
        new CocktailDbError(lastKind, lastKind === "timeout" ? "TheCocktailDB took too long to answer." : "TheCocktailDB is not reachable right now.");
      if (attempt >= retries) throw giveUp();
      const remaining = deadline - now();
      if (remaining < MIN_REMAINING_FOR_RETRY_MS) throw giveUp();
      const delay = Math.min(MAX_RETRY_DELAY_MS, Math.max(retryAfterMs, 300 * 2 ** attempt + Math.random() * 200));
      if (remaining - delay < MIN_ATTEMPT_MS) throw giveUp();
      await sleep(delay);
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
  const safeQuery = (v: string): string => {
    if (!SAFE_QUERY.test(v)) throw new CocktailDbError("bad_input", "Invalid search text.");
    return v;
  };

  return {
    premium,
    /** Full recipe by id; null when not found. Always use this before showing or claiming a recipe. */
    async lookup(id: string): Promise<Recipe | null> {
      if (!DRINK_ID.test(id)) throw new CocktailDbError("bad_input", "Invalid drink id.");
      const [d] = await parseRows("lookup.php", { i: id }, RawDrink);
      return d ? toRecipe(d) : null;
    },
    async search(name: string): Promise<Recipe[]> {
      return (await parseRows("search.php", { s: safeQuery(name) }, RawDrink)).map(toRecipe);
    },
    /** First-letter search (free): all drinks starting with one letter or digit. */
    async searchByLetter(letter: string): Promise<Recipe[]> {
      if (!/^[A-Za-z0-9]$/.test(letter)) throw new CocktailDbError("bad_input", "Invalid letter.");
      return (await parseRows("search.php", { f: letter }, RawDrink)).map(toRecipe);
    },
    /** Single-ingredient filter (free). Summaries only: do not treat as proof the user can make the drink. */
    async filterByIngredient(ingredient: string): Promise<DrinkSummary[]> {
      return (await parseRows("filter.php", { i: safeQuery(ingredient) }, RawSummary)).map(toSummary);
    },
    /** Premium multi-ingredient filter. */
    async filterByIngredients(ingredients: string[]): Promise<DrinkSummary[]> {
      requirePremium();
      return (await parseRows("filter.php", { i: ingredients.map(safeQuery).join(",") }, RawSummary)).map(toSummary);
    },
    /** Premium popular list (summaries). */
    async popular(): Promise<DrinkSummary[]> {
      requirePremium();
      return (await parseRows("popular.php", {}, RawSummary)).map(toSummary);
    },
  };
}
