// Route table for the app shell. Pure: unit-tested in tests/unit/routes.test.ts.
// Every path here must also be in public/_redirects (SPA fallback on Netlify).
export type RouteId = "home" | "snap" | "bar" | "settings" | "not-found";

export interface Route {
  id: RouteId;
  path: string;
  title: string;
  tabLabel: string;
}

export const TABS: readonly Route[] = [
  { id: "home", path: "/", title: "Pocket Bartender", tabLabel: "Home" },
  { id: "snap", path: "/snap", title: "Snap", tabLabel: "Snap" },
  { id: "bar", path: "/bar", title: "My bar", tabLabel: "My bar" },
  { id: "settings", path: "/settings", title: "Settings", tabLabel: "Settings" },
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
  return TABS.find((r) => r.path === p) ?? NOT_FOUND;
}

/** True for links the router should handle in-page (same origin, a known route). */
export function isAppLink(url: URL, origin: string): boolean {
  return url.origin === origin && matchRoute(url.pathname).id !== "not-found";
}
