// Mocks for the app specs: /api/drinks/* and /api/vision from Felix's recorded fixtures (converted with his own toRecipe),
// TheCocktailDB pictures, and a signed-in Supabase session seeded into localStorage. No live network.
import { readFileSync } from "node:fs";
import type { BrowserContext, Page, Route } from "@playwright/test";
import { toRecipe } from "../../../netlify/functions/_shared/cocktaildb";
import type { Recipe } from "../../../src/shared/contracts/drinks";
import { FAKE_REF, FAKE_SUPABASE_URL } from "./site";

const fx = (name: string): Record<string, unknown> => (JSON.parse(readFileSync(new URL(`../../fixtures/cocktaildb/${name}.json`, import.meta.url), "utf8")) as { drinks: Record<string, unknown>[] }).drinks[0] ?? {};
const rec = (name: string): Recipe => toRecipe(fx(name) as Parameters<typeof toRecipe>[0]);

export const MARGARITA = rec("lookup-11007");
export const DAIQUIRI = rec("lookup-11006");
export const MOCKTAIL = rec("lookup-12560-non-alcoholic");
export const OPTIONAL = rec("lookup-12864-optional-alcohol");
export const ALL: Recipe[] = [MARGARITA, DAIQUIRI, MOCKTAIL, OPTIONAL];

export const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const json = (route: Route, body: unknown, status = 200, headers: Record<string, string> = {}) =>
  route.fulfill({ status, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

export interface DrinksMock { kind?: "popular" | "classic"; picksStatus?: number; retryAfter?: string; hits: string[]; /** Recipes the mock serves (default: all four fixtures). */ pool?: Recipe[] }

/** Works on pages and contexts (use the context for service-worker traffic). */
export async function mockDrinks(target: Page | BrowserContext, opts: Partial<DrinksMock> = {}): Promise<DrinksMock> {
  const state: DrinksMock = { hits: [], ...opts };
  await target.route("**/api/drinks/**", (route) => {
    const url = new URL(route.request().url());
    state.hits.push(url.pathname + url.search);
    if (url.pathname.endsWith("/picks")) {
      if (state.picksStatus && state.picksStatus !== 200) return json(route, { error: { code: state.picksStatus === 429 ? "rate_limited" : "internal", message: "x" } }, state.picksStatus, state.retryAfter ? { "retry-after": state.retryAfter } : {});
      return json(route, { version: 1, kind: state.kind ?? "classic", day: "2026-11-29", drinks: state.pool ?? ALL });
    }
    if (url.pathname.endsWith("/lookup")) {
      const d = (state.pool ?? ALL).find((r) => r.id === url.searchParams.get("id"));
      return d ? json(route, { version: 1, drink: d }) : json(route, { error: { code: "not_found", message: "Not found" } }, 404);
    }
    if (url.pathname.endsWith("/candidates")) return json(route, { version: 1, drinks: ALL });
    return json(route, { error: { code: "not_found", message: "x" } }, 404);
  });
  return state;
}

export async function mockImages(target: Page | BrowserContext): Promise<void> {
  await target.route("https://www.thecocktaildb.com/images/**", (route) => route.fulfill({ status: 200, contentType: "image/png", headers: { "access-control-allow-origin": "*" }, body: PNG }));
}

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
export function fakeSession(email = "sam@example.test") {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: user.id, aud: "authenticated", role: "authenticated", exp: now + 3600, email })}.sig`;
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "refresh-fake", user };
}

/** Seeds a signed-in session before the app starts, and answers the Supabase calls the client may make. */
export async function signIn(page: Page): Promise<void> {
  const session = fakeSession();
  await page.addInitScript(([key, value]) => { window.localStorage.setItem(key as string, value as string); }, [`sb-${FAKE_REF}-auth-token`, JSON.stringify(session)]);
  const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" };
  await page.route(`${FAKE_SUPABASE_URL}/auth/v1/**`, (route) => {
    if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(route.request().url().includes("/user") ? session.user : session) });
  });
}

/** Skip the first-launch welcome card (tests that are not about it). */
export async function seenWelcome(page: Page): Promise<void> {
  await page.addInitScript(() => { window.localStorage.setItem("pb.ageNotice.v1", "seen"); });
}

export const VISION_OK = { version: 1, mode: "bar", items: [{ name: "gin", seen: "Tanqueray", confidence: 0.9 }, { name: "lime juice", seen: null, confidence: 0.8 }], dish: null };
