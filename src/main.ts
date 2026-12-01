import "./styles/tokens.css";
import "./styles/app.css";
import { h } from "./lib/dom";
import { isAppLink, matchRoute, tabsHidden, type Route, type RouteId } from "./lib/routes";
import { NAVIGATE_EVENT, navigate, previousTitle, setCurrentTitle } from "./lib/router";
import { announce, setAnnouncer } from "./lib/announce";
import { applyTheme, getTheme } from "./lib/theme";
import { initInstallEvents } from "./install";
import { registerServiceWorker } from "./sw-register";
import { buildShell, footerLinks } from "./views/shell";
import { setToastHost, showToast } from "./views/toast";
import { openWelcome, shouldWelcome } from "./views/welcome";
import { COPY } from "./views/copy";
import { isSignedIn } from "./lib/session";
import { listenForSignInRequests } from "./views/auth-dialog";
import { homeView } from "./views/home";
import { snapView } from "./views/snap";
import { barView } from "./views/bar";
import { settingsView } from "./views/settings";
import { resultsView } from "./views/results";
import { drinkView } from "./views/drink";
import { favouritesView } from "./views/favourites";
import { howItWorksView, resourcesView } from "./views/static-pages";
import { notFoundView } from "./views/not-found";
import { comingSoonView } from "./views/coming-soon";
import type { Unmount, ConsoleModule } from "./shared/contracts/mount";
import type { View, ViewCtx } from "./views/types";

applyTheme(getTheme());

const VIEWS: Record<Exclude<RouteId, "auth" | "console" | "not-found">, View> = {
  home: homeView, snap: snapView, bar: barView, favourites: favouritesView, settings: settingsView,
  results: resultsView, drink: drinkView, "how-it-works": howItWorksView, resources: resourcesView,
};

// The Agent Console (Theo) lives in src/pages/console. The glob is empty when the module isn't there yet, so the build never breaks.
const consoleModules = import.meta.glob<ConsoleModule>("./pages/console/index.ts");

const shell = buildShell();
const main = h("main", { id: "main", class: "app", tabindex: "-1" });
setAnnouncer(shell.announcer);
setToastHost(shell.toasts);

let leave: Unmount | null = null;
const leaveFns: (() => void)[] = [];
let renderToken = 0;
let firstLoad = true;

function runLeave(): void {
  try { leave?.(); } catch { /* a failing unmount must not block navigation */ }
  leave = null;
  for (const fn of leaveFns.splice(0)) { try { fn(); } catch { /* ignore */ } }
}

function mountAuthRoute(token: number, moveFocus: boolean): void {
  void import("./auth").then(({ mountAuthPage }) => {
    if (token !== renderToken) return;
    const holder = h("div", {});
    main.replaceChildren(holder);
    const result = mountAuthPage(holder) as unknown;
    if (typeof result === "function") leave = result as Unmount;
    if (moveFocus) main.querySelector("h1")?.focus();
  }).catch(() => { if (token === renderToken) main.replaceChildren(notFoundView()); });
}

function mountConsoleRoute(token: number, moveFocus: boolean, route: Route): void {
  const loader = Object.values(consoleModules)[0];
  if (!loader) { main.replaceChildren(comingSoonView(route.title), footerLinks()); return; }
  void loader().then(async ({ mountConsole }) => {
    if (token !== renderToken) return;
    const holder = h("div", {});
    main.replaceChildren(holder);
    const un = await mountConsole(holder);
    if (token !== renderToken) { un(); return; }
    leave = un;
    if (moveFocus) main.querySelector("h1")?.focus();
  }).catch(() => { if (token === renderToken) main.replaceChildren(comingSoonView(route.title), footerLinks()); });
}

// A Google (or email-link) sign-in leaves the app and comes back through /auth/callback or /auth/confirm, which reload the page
// on the screen the person was on. Remember the trip so the first screen after it can say "You're signed in".
const RETURN_KEY = "pb.signInReturn";
function markSignInReturn(): void { try { window.sessionStorage.setItem(RETURN_KEY, "1"); } catch { /* storage blocked */ } }
async function toastAfterSignInReturn(): Promise<void> {
  try {
    if (window.sessionStorage.getItem(RETURN_KEY) !== "1") return;
    window.sessionStorage.removeItem(RETURN_KEY);
  } catch { return; }
  if (await isSignedIn()) { announce(COPY.signedInToast); showToast({ kind: "success", text: COPY.signedInToast }); }
}

function setHeader(route: Route): void {
  shell.title.textContent = route.title;
  shell.title.classList.toggle("is-display", route.id === "home");
  const drill = route.parent !== undefined && route.id !== "home";
  shell.auth.hidden = route.id === "auth";
  shell.back.hidden = !drill;
  if (drill) {
    const from = previousTitle();
    const canGoBack = from !== null;
    shell.back.setAttribute("href", route.parent ?? "/");
    shell.back.setAttribute("aria-label", `Back to ${from ?? (route.parent === "/" ? "Home" : matchRoute(route.parent ?? "/").title)}`);
    shell.back.dataset.history = canGoBack ? "1" : "";
  }
}

function render(moveFocus: boolean): void {
  const route = matchRoute(window.location.pathname);
  renderToken += 1;
  const token = renderToken;
  runLeave();
  const hideTabs = tabsHidden(route);
  shell.tabbar.hidden = hideTabs;
  document.documentElement.classList.toggle("no-tabbar", hideTabs);
  setHeader(route);
  const ctx: ViewCtx = { title: route.title, path: window.location.pathname, alive: () => token === renderToken, onLeave: (fn) => { leaveFns.push(fn); }, firstLoad };
  if (route.id === "auth") {
    main.replaceChildren(h("h1", { tabindex: "-1" }, route.title));
    mountAuthRoute(token, moveFocus);
  } else if (route.id === "console") {
    main.replaceChildren(h("h1", { tabindex: "-1" }, route.title));
    mountConsoleRoute(token, moveFocus, route);
  } else if (route.id === "not-found") {
    main.replaceChildren(notFoundView(), footerLinks());
  } else {
    main.replaceChildren(VIEWS[route.id](ctx), footerLinks());
  }
  if (firstLoad && route.id !== "auth") {
    // The age notice shows on whatever screen the person lands on first, including a shared deep link.
    if (shouldWelcome()) queueMicrotask(() => openWelcome(main.querySelector<HTMLElement>("h1")));
    void toastAfterSignInReturn();
  }
  if (route.id === "auth" && (route.path === "/auth/callback" || route.path === "/auth/confirm")) markSignInReturn();
  firstLoad = false;
  setCurrentTitle(route.id === "home" ? "Home" : route.title);
  document.title = route.id === "home" ? "Pocket Bartender" : `${route.title} · Pocket Bartender`;
  const tabId = route.parentTab ?? route.id;
  for (const a of shell.tabLinks) {
    if (a.dataset.route === tabId && route.id !== "drink") a.setAttribute("aria-current", "page");
    else a.removeAttribute("aria-current");
  }
  const hash = window.location.hash.slice(1);
  const target = hash ? document.getElementById(hash) : null;
  if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
  if (moveFocus && route.id !== "auth" && route.id !== "console") main.querySelector("h1")?.focus({ preventScroll: true });
}

document.addEventListener("click", (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = (e.target as Element | null)?.closest("a");
  if (!a || a.target || a.hasAttribute("download")) return;
  // Back goes to the real previous screen when we have one.
  if (a === shell.back && a.dataset.history === "1") { e.preventDefault(); history.back(); return; }
  const url = new URL(a.href, window.location.href);
  if (!isAppLink(url, window.location.origin)) return;
  e.preventDefault();
  navigate(url.pathname + url.search + url.hash);
});
window.addEventListener(NAVIGATE_EVENT, () => render(true));
window.addEventListener("popstate", () => render(true));
listenForSignInRequests();

const updateOnline = () => {
  shell.banner.hidden = navigator.onLine;
  document.documentElement.classList.toggle("is-offline", !navigator.onLine);
};
// The banner appears silently, so say it too (one polite live region).
window.addEventListener("online", () => { updateOnline(); announce(COPY.backOnline); });
window.addEventListener("offline", () => { updateOnline(); announce(COPY.offline); });

const app = document.getElementById("app");
if (app) {
  app.replaceChildren(shell.header, shell.banner, main, shell.toasts, shell.tabbar, shell.announcer);
  updateOnline();
  render(false);
  initInstallEvents();
  registerServiceWorker(shell.update);
}
