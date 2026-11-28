// Decides how the service worker treats a request. Pure: unit-tested in tests/unit/sw-routing.test.ts.
export type Strategy = "passthrough" | "precache" | "navigation";

export function strategyFor(url: URL, method: string, mode: string, selfOrigin: string, precache: ReadonlySet<string>): Strategy {
  if (method !== "GET") return "passthrough";            // never touch POST/PUT/... (vision, console, approve)
  if (url.origin !== selfOrigin) return "passthrough";   // never intercept cross-origin (Supabase, images, APIs)
  if (url.pathname === "/api" || url.pathname.startsWith("/api/")) return "passthrough"; // /api/* is never cached
  if (url.pathname.startsWith("/auth/")) return "passthrough"; // sign-in callbacks (Phase 2) always hit the network
  if (url.pathname === "/sw.js") return "passthrough";
  if (mode === "navigate") return "navigation";
  if (precache.has(url.pathname)) return "precache";
  return "passthrough";
}
