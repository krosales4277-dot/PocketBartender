import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar } from "../lib/bar";
import { favourites, inWindow, type Favourite } from "../lib/favourites";
import { getPicks, ApiFailure, rememberRecipes } from "../lib/api";
import { loadPrefs, savePrefs } from "../lib/prefs";
import type { PicksResponse } from "../shared/contracts/drinks";
import { attributionLine, compact, button, drinkCard, linkButton, rateLimitedCard, segmented, skeletonCards, statusCard } from "./components";
import { cardContext, isMocktail, nonAlcoholicOf, rankRecipes } from "./ranking";
import { COPY } from "./copy";
import { AUTH_CHANGED_EVENT, authConfiguredHint, storedEmail } from "./header-account";
import { openAuthSheet } from "./auth-dialog";
import type { View } from "./types";

let cachedPicks: PicksResponse | null = null; // this visit only; the service worker keeps the offline copy

export const homeView: View = (ctx) => {
  const root = h("div", {});
  const h1 = h("h1", { tabindex: "-1" }, "Pocket Bartender");
  const mock = h("button", { type: "button", class: "btn btn-secondary", "aria-pressed": "false" }, svgIcon("leaf", "m"), COPY.mocktailsOnly);
  // /?mocktails=1 (the drink page's "Browse mocktails" link) turns the filter on for this visit without saving it.
  const forced = new URLSearchParams(window.location.search).get("mocktails") === "1";
  if (forced) mock.setAttribute("aria-pressed", "true");
  void loadPrefs().then((p) => { if (p.mocktailsDefault && !forced) mock.setAttribute("aria-pressed", "true"); });
  const setMocktails = (on: boolean, announceIt: boolean) => {
    mock.setAttribute("aria-pressed", String(on));
    void loadPrefs().then((p) => savePrefs({ ...p, mocktailsDefault: on }));
    if (announceIt) announce(on ? COPY.mocktailsOn : COPY.mocktailsOff);
    void paintPicks();
  };
  mock.addEventListener("click", () => { setMocktails(mock.getAttribute("aria-pressed") !== "true", true); });
  // Snap needs an account: say so under the hero while signed out (only when sign-in is set up in this build).
  const signInLink = h("button", { type: "button", class: "link-btn" }, COPY.homeSignIn);
  const signInNote = h("p", { class: "muted small hero-signin", hidden: true }, COPY.homeSignInNote, " ", signInLink);
  const paintSignIn = () => { signInNote.hidden = !authConfiguredHint() || storedEmail() !== null; };
  paintSignIn();
  window.addEventListener(AUTH_CHANGED_EVENT, paintSignIn);
  ctx.onLeave(() => window.removeEventListener(AUTH_CHANGED_EVENT, paintSignIn));
  signInLink.addEventListener("click", () => { void openAuthSheet("sign-in", () => (signInLink.isConnected && !signInNote.hidden ? signInLink : document.getElementById("main"))).catch(() => undefined); });
  const hero = h("section", { class: "hero", "aria-labelledby": "hero-title" },
    h("div", { class: "hero-inner" },
      svgIcon("camera", "l", "hero-icon"),
      h("h2", { id: "hero-title" }, COPY.snapAction),
      h("p", {}, "Snap what you have and find the best drinks you can make with it."),
      linkButton(COPY.snapAction, "/snap", "btn btn-primary btn-block btn-tall", "camera"),
      linkButton(COPY.typeAction, "/bar", "btn btn-secondary btn-block"),
      mock,
      h("p", { class: "muted small" }, svgIcon("info", "s"), COPY.snapPrivacy),
      signInNote));

  const picksHost = h("section", { class: "section", "aria-labelledby": "picks-title" });
  const favHost = h("section", { class: "section", "aria-labelledby": "fav-title" });
  let stopRate = () => undefined as void;
  ctx.onLeave(() => stopRate());

  async function paintPicks(): Promise<void> {
    stopRate();
    await bar.load();
    const prefs = await loadPrefs();
    const mocktailsOnly = mock.getAttribute("aria-pressed") === "true";
    const render = (data: PicksResponse, fromCache: boolean) => {
      const popular = data.kind === "popular";
      const names = bar.names();
      let ranked = rankRecipes(data.drinks, names, prefs.staples);
      if (mocktailsOnly) ranked = ranked.filter((r) => isMocktail(r.recipe));
      const nonAlc = nonAlcoholicOf(data.drinks, names, prefs.staples);
      picksHost.replaceChildren(...compact(
        h("h2", { id: "picks-title" }, popular ? COPY.topTitle : COPY.classicsTitle),
        h("p", { class: "muted" }, popular ? COPY.topSub : COPY.classicsSub),
        fromCache ? h("p", { class: "muted" }, COPY.offlineCached) : null,
        names.length === 0 ? h("div", { class: "banner-card" }, h("p", {}, COPY.noBar),
          h("div", { class: "actions" }, linkButton("Open My bar", "/bar", "btn btn-secondary"), linkButton(COPY.snapAction, "/snap", "btn btn-secondary", "camera"))) : null,
        mocktailsOnly && ranked.length === 0 ? statusCard("empty", COPY.noMocktailsToday, "Turn off Mocktails only to see all of today's picks.", [button(COPY.showAllDrinks, "btn btn-secondary", undefined, () => { setMocktails(false, true); mock.focus(); })]) : null,
        h("div", { class: "stack" }, ...ranked.slice(0, 5).map((i) => drinkCard(i.recipe, cardContext(i, names, prefs.staples, nonAlc, popular ? "popular" : "classics")))),
      ));
    };
    if (cachedPicks) render(cachedPicks, false);
    else { picksHost.replaceChildren(h("h2", { id: "picks-title" }, "Today's picks"), skeletonCards(3)); }
    try {
      const data = await getPicks();
      if (!ctx.alive()) return;
      cachedPicks = data;
      render(data, false);
    } catch (e) {
      if (!ctx.alive()) return;
      const f = e instanceof ApiFailure ? e : null;
      if (f?.kind === "rate_limited") { const r = rateLimitedCard(COPY.rateLimited, f.retryAfter, () => { void paintPicks(); }); stopRate = r.stop; picksHost.replaceChildren(h("h2", { id: "picks-title" }, "Today's picks"), r.el); return; }
      if (f?.kind === "offline") {
        picksHost.replaceChildren(h("h2", { id: "picks-title" }, "Today's picks"), statusCard("offline", "You're offline", COPY.offlineEmpty, [linkButton("Open My bar", "/bar", "btn btn-secondary"), linkButton("Open favourites", "/favourites", "btn btn-secondary")]));
        return;
      }
      picksHost.replaceChildren(h("h2", { id: "picks-title" }, "Today's picks"), statusCard("error", COPY.homeError, COPY.error, [button("Try again", "btn btn-primary", "refresh", () => { void paintPicks(); })]));
    }
  }

  // Favourites: This week | This month (device only).
  let windowDays: 7 | 30 = 7;
  const favList = h("div", { class: "stack" });
  const paintFav = async (announceIt = false) => {
    try { await favourites.load(); await bar.load(); } catch { /* handled below */ }
    const all = favourites.list();
    const shown = inWindow(all, windowDays).slice(0, 5);
    favList.replaceChildren();
    if (all.length === 0) favList.append(statusCard("empty", "No favourites yet", COPY.favEmptyAll, [linkButton("Find a drink", "/", "btn btn-secondary")]));
    else if (shown.length === 0) favList.append(statusCard("empty", windowDays === 7 ? "Nothing this week" : "Nothing this month", windowDays === 7 ? COPY.favEmptyWindow : COPY.favEmptyMonth, [linkButton("See all favourites", "/favourites", "btn btn-secondary")]));
    else {
      const prefs = await loadPrefs();
      const recipes = shown.filter((f): f is Favourite & { recipe: NonNullable<Favourite["recipe"]> } => f.recipe !== null);
      rememberRecipes(recipes.map((f) => f.recipe));
      const ranked = rankRecipes(recipes.map((f) => f.recipe), bar.names(), prefs.staples);
      const order = new Map(recipes.map((f, i) => [f.id, i]));
      ranked.sort((a, b) => (order.get(a.recipe.id) ?? 0) - (order.get(b.recipe.id) ?? 0));
      for (const i of ranked) favList.append(drinkCard(i.recipe, cardContext(i, bar.names(), prefs.staples, []), "compact"));
    }
    if (announceIt) announce(`Showing ${shown.length} favourites from the last ${windowDays} days`);
  };
  const seg = segmented<"week" | "month">("fav-window", "Favourites period", [{ value: "week", label: COPY.favWeek }, { value: "month", label: COPY.favMonth }], "week", (v) => {
    windowDays = v === "week" ? 7 : 30;
    void paintFav(true);
  });
  favHost.append(h("h2", { id: "fav-title" }, COPY.favTitle), seg, favList, h("p", { class: "muted small" }, COPY.favLocalHome));
  const stopFav = favourites.subscribe(() => { if (ctx.alive()) void paintFav(); });
  ctx.onLeave(stopFav);

  root.append(h1, hero, picksHost, favHost, attributionLine());
  void paintPicks();
  void paintFav();
  return root;
};
