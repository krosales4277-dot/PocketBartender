// The app's routes (client-side, served by the SPA shell). Build-time check (ADR 0002 §7):
// every `redirect` here has a `<from> /index.html 200` line in public/_redirects, and no other 200
// rewrite to /index.html exists; src/lib/routes.ts recognises every `example`.
// `auth` is a UI hint only (what the page asks for); the server enforces access per endpoint.
import type { Auth } from "./endpoints";

export interface AppRoute {
  id: string;
  pattern: string;
  /** The `from` value in public/_redirects; null for "/" (served by index.html directly). */
  redirect: string | null;
  /** A concrete path the router must match. */
  example: string;
  auth: Auth;
  /** Lazy-mounted module (see mount.ts), or null for a view in src/views/. */
  mount: "console" | "auth" | null;
}

export const APP_ROUTES: readonly AppRoute[] = [
  { id: "home", pattern: "/", redirect: null, example: "/", auth: "public", mount: null },
  { id: "drink", pattern: "/drink/:id", redirect: "/drink/*", example: "/drink/11007", auth: "public", mount: null },
  { id: "bar", pattern: "/bar", redirect: "/bar", example: "/bar", auth: "public", mount: null },
  { id: "snap", pattern: "/snap", redirect: "/snap", example: "/snap", auth: "signed_in", mount: null },
  { id: "favourites", pattern: "/favourites", redirect: "/favourites", example: "/favourites", auth: "public", mount: null },
  { id: "how-it-works", pattern: "/how-it-works", redirect: "/how-it-works", example: "/how-it-works", auth: "public", mount: null },
  { id: "resources", pattern: "/resources", redirect: "/resources", example: "/resources", auth: "public", mount: null },
  { id: "settings", pattern: "/settings", redirect: "/settings", example: "/settings", auth: "public", mount: null },
  { id: "console", pattern: "/console", redirect: "/console", example: "/console", auth: "super_admin", mount: "console" },
  { id: "auth-callback", pattern: "/auth/callback", redirect: "/auth/callback", example: "/auth/callback", auth: "public", mount: "auth" },
  { id: "auth-confirm", pattern: "/auth/confirm", redirect: "/auth/confirm", example: "/auth/confirm", auth: "public", mount: "auth" },
  { id: "auth-reset", pattern: "/auth/reset", redirect: "/auth/reset", example: "/auth/reset", auth: "public", mount: "auth" },
];

/** The `_redirects` lines the app needs, in route order. */
export function expectedRedirectLines(routes: readonly AppRoute[] = APP_ROUTES): string[] {
  return routes.flatMap((r) => (r.redirect ? [`${r.redirect} /index.html 200`] : []));
}

/** Parse `_redirects` into normalised "from to status" lines (comments and blank lines dropped). */
export function parseRedirects(text: string): string[] {
  return text.split("\n").map((l) => l.replace(/#.*$/, "").trim()).filter(Boolean).map((l) => l.split(/\s+/).join(" "));
}
