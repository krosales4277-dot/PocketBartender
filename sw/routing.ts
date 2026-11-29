// Decides how the service worker treats a request. Pure: unit-tested in tests/unit/sw-routing.test.ts.
//   precache      app shell files: cache first
//   navigation    pages: network, fall back to the cached shell (the app reads My bar and favourites from IndexedDB)
//   drinks-api    GET /api/drinks/*: network first, fall back to the last good copy (offline recipes)
//   image         TheCocktailDB pictures (crossorigin="anonymous", readable ok answers only): cache first, capped
//   passthrough   everything else: never touched, never cached
export type Strategy = "passthrough" | "precache" | "navigation" | "drinks-api" | "image";

export const IMAGE_HOST = "www.thecocktaildb.com";
export const IMAGE_CAP = 200;
export const DRINKS_CAP = 120;

export function strategyFor(url: URL, method: string, mode: string, selfOrigin: string, precache: ReadonlySet<string>): Strategy {
  if (method !== "GET") return "passthrough";            // never touch POST/PUT/... (vision, console, approve)
  if (url.origin !== selfOrigin) {
    // Only TheCocktailDB's own pictures, only over https. Supabase and everything else stay on the network.
    return url.protocol === "https:" && url.hostname === IMAGE_HOST && url.pathname.startsWith("/images/") ? "image" : "passthrough";
  }
  if (url.pathname === "/api/drinks" || url.pathname.startsWith("/api/drinks/")) return "drinks-api";
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return "passthrough"; // vision, console, everything else: never cached
  if (url.pathname.startsWith("/auth/")) return "passthrough"; // sign-in callbacks always hit the network
  if (url.pathname === "/sw.js") return "passthrough";
  if (mode === "navigate") return "navigation";
  if (precache.has(url.pathname)) return "precache";
  return "passthrough";
}

/** Only successful, complete answers are worth keeping for offline use. */
export function cacheableDrinksResponse(status: number): boolean { return status === 200; }
