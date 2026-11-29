import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar, candidateNames } from "../lib/bar";
import { getCandidates, ApiFailure } from "../lib/api";
import { loadPrefs } from "../lib/prefs";
import { MAX_CANDIDATE_INGREDIENTS } from "../shared/contracts/drinks";
import { attributionLine, button, drinkCard, openSheet, rateLimitedCard, skeletonCards, statusCard } from "./components";
import { cardContext, isMocktail, nonAlcoholicOf, rankRecipes } from "./ranking";
import { COPY } from "./copy";
import { navigate } from "../lib/router";
import { snapSession } from "./snap-session";
import type { View } from "./types";

export const resultsView: View = (ctx) => {
  const root = h("div", {});
  const body = h("div", {});
  // Visible count; the one spoken announcement comes from announce() (a role="status" here would read it twice).
  const live = h("p", { class: "lede" });
  let mocktails = false;
  let stopRate = () => undefined as void;
  ctx.onLeave(() => stopRate());

  const filterBtn = button("Filters", "btn btn-secondary", undefined);
  filterBtn.addEventListener("click", () => {
    const before = mocktails;
    openSheet("Filters", (sheetBody, close) => {
      const id = "filter-mock";
      const cb = h("input", { type: "checkbox", id, class: "switch-input", role: "switch" });
      cb.checked = mocktails;
      cb.addEventListener("change", () => { mocktails = cb.checked; });
      sheetBody.append(h("label", { class: "switch-row", for: id }, h("span", {}, COPY.mocktailsOnly), cb),
        h("div", { class: "actions" }, button("Done", "btn btn-primary", undefined, close)));
    }, { returnFocus: filterBtn, onClose: () => { if (mocktails !== before) void run(); } });
  });

  async function run(): Promise<void> {
    stopRate();
    await bar.load();
    const prefs = await loadPrefs();
    const names = snapSession.items ?? bar.names();
    const list = candidateNames(names.map((name) => ({ name, addedAt: 0 })), MAX_CANDIDATE_INGREDIENTS);
    if (list.length === 0) {
      live.textContent = "";
      body.replaceChildren(statusCard("empty", "Nothing to show yet", COPY.resultsEmpty, [
        button("Open My bar", "btn btn-primary", undefined, () => navigate("/bar")), button(COPY.snapAction, "btn btn-secondary", "camera", () => navigate("/snap"))]));
      return;
    }
    body.replaceChildren(skeletonCards());
    try {
      const recipes = await getCandidates(list);
      if (!ctx.alive()) return;
      let ranked = rankRecipes(recipes, names, prefs.staples);
      if (mocktails) ranked = ranked.filter((r) => isMocktail(r.recipe));
      const nonAlc = nonAlcoholicOf(recipes, names, prefs.staples);
      const now = ranked.filter((r) => r.match.scored && r.match.missing.length === 0);
      const rest = ranked.filter((r) => !now.includes(r));
      const text = COPY.resultsCount(ranked.length, now.length);
      live.textContent = text;
      announce(text);
      body.replaceChildren();
      if (ranked.length === 0) { body.append(statusCard("empty", "No drinks found", mocktails ? COPY.resultsNoMocktails : COPY.resultsNone)); return; }
      if (now.length === 0) body.append(h("p", {}, COPY.resultsNone));
      const section = (title: string, items: typeof ranked) => {
        if (items.length === 0) return;
        body.append(h("h2", {}, title), h("div", { class: "stack" }, ...items.map((i) => drinkCard(i.recipe, cardContext(i, names, prefs.staples, nonAlc)))));
      };
      section("Can make now", now);
      section("Closest matches", rest);
    } catch (e) {
      if (!ctx.alive()) return;
      const f = e instanceof ApiFailure ? e : null;
      if (f?.kind === "rate_limited") { const r = rateLimitedCard(COPY.rateLimited, f.retryAfter, () => { void run(); }); stopRate = r.stop; body.replaceChildren(r.el); return; }
      if (f?.kind === "offline") { body.replaceChildren(statusCard("offline", "You're offline", COPY.offline, [button("Try again", "btn btn-secondary", "refresh", () => { void run(); })])); return; }
      body.replaceChildren(statusCard("error", "Couldn't load drinks", COPY.error, [button("Try again", "btn btn-primary", "refresh", () => { void run(); })]));
      body.querySelector<HTMLElement>("h2")?.focus();
    }
  }

  root.append(h("h1", { tabindex: "-1" }, "Results"));
  if (!snapSession.items && ctx.firstLoad) root.append(h("p", { class: "muted" }, svgIcon("info", "s"), COPY.resultsReloaded));
  root.append(live, h("div", { class: "actions" }, filterBtn), body, attributionLine());
  void loadPrefs().then((p) => { mocktails = p.mocktailsDefault; void run(); });
  return root;
};
