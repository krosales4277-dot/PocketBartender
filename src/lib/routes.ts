// Route table for the app shell. Pure: unit-tested in tests/unit/routes.test.ts.
// Every path here must also be in public/_redirects (SPA fallback on Netlify).
export type RouteId =
  | "home" | "snap" | "bar" | "settings"
  | "results" | "drink" | "favourites" | "how-it-works" | "resources" | "console"
  | "auth" | "not-found";

export interface Route {
  id: RouteId;
  path: string;
  title: string;
  tabLabel: string;
  /** Landing pages with no tab bar (/auth/*): the person is mid-task, not browsing. */
  bare?: boolean;
}

export const TABS: readonly Route[] = [
  { id: "home", path: "/", title: "Pocket Bartender", tabLabel: "Home" },
  { id: "snap", path: "/snap", title: "Snap", tabLabel: "Snap" },
  { id: "bar", path: "/bar", title: "My bar", tabLabel: "My bar" },
  { id: "settings", path: "/settings", title: "Settings", tabLabel: "Settings" },
];

/** Routes that are not tabs. Screens that aren't built yet render a "coming soon" page (see main.ts). */
const OTHER: readonly Route[] = [
  { id: "results", path: "/results", title: "Results", tabLabel: "" },
  { id: "favourites", path: "/favourites", title: "Favourites", tabLabel: "" },
  { id: "how-it-works", path: "/how-it-works", title: "How it works", tabLabel: "" },
  { id: "resources", path: "/resources", title: "Resources", tabLabel: "" },
  { id: "console", path: "/console", title: "Console", tabLabel: "" },
  { id: "auth", path: "/auth/callback", title: "Signing in", tabLabel: "", bare: true },
  { id: "auth", path: "/auth/confirm", title: "Confirm your email", tabLabel: "", bare: true },
  { id: "auth", path: "/auth/reset", title: "Reset password", tabLabel: "", bare: true },
];

/** Routes with a dynamic last segment, matched by prefix (docs/design/app-flows.md, APP_ROUTES). */
const DYNAMIC: readonly { prefix: string; route: Route }[] = [
  { prefix: "/drink/", route: { id: "drink", path: "/drink", title: "Drink", tabLabel: "" } },
  { prefix: "/console/agents/", route: { id: "console", path: "/console", title: "Console", tabLabel: "" } },
  { prefix: "/console/proposals/", route: { id: "console", path: "/console", title: "Console", tabLabel: "" } },
];

export const NOT_FOUND: Route = { id: "not-found", path: "", title: "Page not found", tabLabel: "" };

/** Normalise a pathname: collapse repeated slashes, drop a trailing slash (except root), lower-case. */
export function normalisePath(pathname: string): string {
  let p = pathname.replace(/\/{2,}/g, "/").toLowerCase();
  if (!p.startsWith("/")) p = `/${p}`;
  if (p.length > 1 && p.endsWith("/")) p = p.slice(0, -1);
  if (p === "/index.html") p = "/";
  return p;
}

export function matchRoute(pathname: string): Route {
  const p = normalisePath(pathname);
  const exact = TABS.find((r) => r.path === p) ?? OTHER.find((r) => r.path === p);
  if (exact) return exact;
  const dyn = DYNAMIC.find((d) => p.startsWith(d.prefix) && p.length > d.prefix.length && !p.slice(d.prefix.length).includes("/"));
  return dyn?.route ?? NOT_FOUND;
}

/** True for links the router should handle in-page (same origin, a known route). */
export function isAppLink(url: URL, origin: string): boolean {
  return url.origin === origin && matchRoute(url.pathname).id !== "not-found";
}
