import "./styles/tokens.css";
import "./styles/app.css";
import { h, icon } from "./lib/dom";
import { ICONS } from "./lib/icons";
import { TABS, isAppLink, matchRoute, type RouteId } from "./lib/routes";
import { initInstallEvents } from "./install";
import { registerServiceWorker } from "./sw-register";
import { homeView } from "./views/home";
import { snapView } from "./views/snap";
import { barView } from "./views/bar";
import { settingsView } from "./views/settings";
import { notFoundView } from "./views/not-found";
import { comingSoonView } from "./views/coming-soon";
import type { Unmount } from "./shared/contracts/mount";

const VIEWS: Record<Exclude<RouteId, "auth">, (title: string) => HTMLElement> = {
  home: homeView,
  snap: snapView,
  bar: barView,
  settings: settingsView,
  results: comingSoonView,
  drink: comingSoonView,
  favourites: comingSoonView,
  "how-it-works": comingSoonView,
  resources: comingSoonView,
  console: comingSoonView,
  "not-found": notFoundView,
};

// The /auth/* landing pages load their own chunk. `leave` runs when the route changes.
let leave: Unmount | null = null;
let renderToken = 0;

const main = h("main", { id: "main", class: "app", tabindex: "-1" });
const tabbar = h("nav", { class: "tabbar", "aria-label": "Main" });
const tabLinks = TABS.map((t) => {
  const a = h("a", { href: t.path, "data-route": t.id }, icon([...ICONS[t.id as keyof typeof ICONS]]), t.tabLabel);
  tabbar.append(a);
  return a;
});

const offline = h("div", { class: "toast", role: "status", hidden: true },
  h("p", {}, "You're offline. The app still opens, and drink search will need a connection."));
const update = h("div", { class: "toast", role: "status", hidden: true },
  h("p", {}, ""), h("button", { type: "button", class: "btn btn-primary", hidden: true }, ""));

function mountAuthRoute(token: number, moveFocus: boolean): void {
  void import("./auth").then(({ mountAuthPage }) => {
    if (token !== renderToken) return; // the person already moved on
    const holder = h("div", {});
    main.replaceChildren(holder);
    // mountAuthPage returns whether the path was an /auth/* page (or, per the shared Mount contract, an Unmount).
    const result = mountAuthPage(holder) as unknown;
    if (typeof result === "function") leave = result as Unmount;
    if (moveFocus) main.querySelector("h1")?.focus();
  }).catch(() => {
    if (token === renderToken) main.replaceChildren(notFoundView());
  });
}

function render(moveFocus: boolean): void {
  const route = matchRoute(window.location.pathname);
  renderToken += 1;
  try { leave?.(); } catch { /* a failing unmount must not block navigation */ }
  leave = null;
  tabbar.hidden = route.bare === true;
  if (route.id === "auth") {
    main.replaceChildren(h("h1", { tabindex: "-1" }, route.title));
    mountAuthRoute(renderToken, moveFocus);
  } else {
    main.replaceChildren(VIEWS[route.id](route.title));
  }
  document.title = route.id === "home" ? "Pocket Bartender" : `${route.title} · Pocket Bartender`;
  for (const a of tabLinks) {
    if (a.dataset.route === route.id) a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const hash = window.location.hash.slice(1);
  const target = hash ? document.getElementById(hash) : null;
  if (target) target.scrollIntoView();
  else window.scrollTo(0, 0);
  // After in-app navigation, move focus to the new page's heading so screen readers announce it.
  if (moveFocus) main.querySelector("h1")?.focus();
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest("a");
  if (!a || a.target || a.hasAttribute("download")) return;
  const url = new URL(a.href, window.location.href);
  if (!isAppLink(url, window.location.origin)) return;
  e.preventDefault();
  if (url.pathname + url.hash !== window.location.pathname + window.location.hash) {
    history.pushState(null, "", url.pathname + url.search + url.hash);
  }
  render(true);
});
window.addEventListener("popstate", () => render(true));

const updateOnline = () => { offline.hidden = navigator.onLine; };
window.addEventListener("online", updateOnline);
window.addEventListener("offline", updateOnline);

const app = document.getElementById("app");
if (app) {
  app.replaceChildren(main, offline, update, tabbar);
  updateOnline();
  render(false);
  initInstallEvents();
  registerServiceWorker(update);
}
