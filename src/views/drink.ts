import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { bar } from "../lib/bar";
import { favourites } from "../lib/favourites";
import { knownRecipe, knownRecipes, lookupDrink, getPicks, ApiFailure } from "../lib/api";
import { loadPrefs } from "../lib/prefs";
import { drinkIdFrom } from "../lib/routes";
import { allergensFor } from "../lib/allergens";
import { alcoholLabel, alcoholNote, analyze, hasScore, type Match } from "../lib/match";
import { reasons } from "../lib/reasons";
import { toDrinkRecord, type Recipe } from "../shared/contracts/drinks";
import { ARTICLES } from "../content/articles";
import { attributionLine, bandChip, compact, alcoholBadge, button, externalLink, favouriteButton, linkButton, photo, rateLimitedCard, scoreBadge, skeletonCards, statusCard, visibleReasons } from "./components";
import { nonAlcoholicOf, rankRecipes, staplesFor } from "./ranking";
import { COPY, reasonText } from "./copy";
import type { View } from "./types";


const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** have / missing / substitution / optional for one recipe line, from Lou's analysis (names as the recipe gives them). */
function lineStatus(name: string, measure: string | null, m: Match): "have" | "missing" | "substitution" | "optional" {
  const keys = [norm(name)];
  if (measure && /^juice of/i.test(measure.trim())) keys.push(`${norm(name)} juice`);
  const hit = (list: readonly string[]) => list.some((n) => keys.includes(norm(n)));
  if (hit(m.have)) return "have";
  if (hit(m.missing)) return "missing";
  if (m.substitutions.some((s) => keys.includes(norm(s.for)))) return "substitution";
  return "optional";
}

/** The recipe text as TheCocktailDB gives it, split into sentences for an ordered list (nothing added or reworded). */
export function instructionSteps(text: string): string[] {
  const parts = text.split(/\r?\n+|(?<=[.!?])\s+(?=[A-Z])/).map((p) => p.trim()).filter(Boolean);
  return parts.length ? parts : [text];
}

/** The recipe's page on TheCocktailDB (https://www.thecocktaildb.com/drink/<id>). */
export function creditUrl(recipe: Recipe): string {
  return `https://www.thecocktaildb.com/drink/${encodeURIComponent(recipe.id)}`;
}

export const drinkView: View = (ctx) => {
  const root = h("div", {});
  const id = drinkIdFrom(ctx.path) ?? "";
  let stopRate = () => undefined as void;
  // Ask for picks at most once per visit to this page (avoids a request loop when no mocktail is known).
  let probedAlt = false;
  let focusedOnce = false;
  ctx.onLeave(() => stopRate());

  async function render(recipe: Recipe): Promise<void> {
    await bar.load();
    const prefs = await loadPrefs();
    const names = bar.names();
    const staples = staplesFor(prefs.staples);
    const scored = hasScore(names);
    const m = analyze(toDrinkRecord(recipe), names, { staples });
    const display = rankRecipes([recipe], names, prefs.staples)[0]?.match.display ?? 0;
    const kind = alcoholLabel(recipe.alcoholic).kind;
    const rs = visibleReasons(reasons(toDrinkRecord(recipe), names, { staples }), scored);
    const allergens = allergensFor(recipe.ingredients.map((i) => i.name));
    // The best-scoring non-alcoholic recipe we know (same answer every time), or a link to Home with Mocktails only on.
    const bestAlt = () => nonAlcoholicOf(knownRecipes().filter((r) => r.id !== recipe.id), names, prefs.staples)[0];
    const altLine = h("p", { class: "alt-line" });
    const fillAlt = (alt: Recipe | undefined) => altLine.replaceChildren(alt
      ? h("a", { href: `/drink/${encodeURIComponent(alt.id)}` }, COPY.nonAlcAlt)
      : h("a", { href: "/?mocktails=1" }, COPY.nonAlcAltNone));
    const alt = kind === "alcoholic" ? bestAlt() : undefined;
    const needsProbe = kind === "alcoholic" && !alt && !probedAlt && navigator.onLine;
    if (kind === "alcoholic" && !needsProbe) fillAlt(alt);

    const heart = favouriteButton(recipe);
    const ingredients = h("ul", { class: "ingredients" }, ...recipe.ingredients.map((ing) => {
      const st = lineStatus(ing.name, ing.measure, m);
      const mark = !scored ? null : st === "have" ? h("span", { class: "mark mark-have" }, svgIcon("check", "s"), COPY.drinkHave)
        : st === "missing" ? h("span", { class: "mark mark-missing" }, svgIcon("minus-circle", "s"), COPY.drinkMissing)
        : st === "substitution" ? h("span", { class: "mark" }, svgIcon("info", "s"), COPY.substitution(m.substitutions.find((s) => norm(s.for) === norm(ing.name))?.have ?? "", ing.name))
        : null;
      const optional = st === "optional" && m.optional.some((n) => norm(n) === norm(ing.name)) ? h("span", { class: "mark" }, COPY.optional) : null;
      return h("li", {}, h("span", { class: "ing-text" }, ing.measure ? `${ing.measure} ` : "", ing.name), mark, optional);
    }));

    root.replaceChildren(...compact(
      h("div", { class: "drink-hero" }, photo(recipe, "detail-photo", "medium"), heart),
      h("h1", { tabindex: "-1", class: "drink-name" }, recipe.name),
      h("div", { class: "labels" }, alcoholBadge(recipe.alcoholic),
        recipe.glass ? h("span", { class: "meta-chip" }, COPY.drinkGlass(recipe.glass)) : null,
        recipe.category ? h("span", { class: "meta-chip" }, recipe.category) : null),
      h("section", { class: "section", "aria-labelledby": "why-title" },
        h("h2", { id: "why-title" }, scored ? "Your match" : "What it needs"),
        scored ? h("div", { class: "match-row" }, scoreBadge(display), bandChip(display, true)) : h("p", {}, h("a", { href: "/bar" }, COPY.scoreNoBar)),
        rs.length ? h("ul", { class: "reasons" }, ...rs.map((r) => h("li", {}, svgIcon("check", "s"), reasonText(r)))) : null),
      h("section", { class: "section", "aria-labelledby": "ing-title" }, h("h2", { id: "ing-title" }, COPY.drinkIngredients), ingredients),
      h("section", { class: "section", "aria-labelledby": "ins-title" }, h("h2", { id: "ins-title" }, COPY.drinkInstructions),
        h("ol", { class: "steps" }, ...instructionSteps(recipe.instructions).map((s) => h("li", {}, s)))),
      allergens.length ? h("p", { class: "note-line" }, svgIcon("alert", "s"), COPY.allergen) : null,
      h("p", { class: "note-line" }, svgIcon("info", "s"), alcoholNote(recipe.alcoholic)),
      kind === "alcoholic" ? altLine : null,
      h("section", { class: "section", "aria-labelledby": "learn-title" }, h("h2", { id: "learn-title" }, COPY.learn),
        h("ul", { class: "link-list" }, ...ARTICLES.map((a) => h("li", {}, externalLink(a.title, a.url, COPY.opensPublisher)))),
        navigator.onLine ? null : h("p", { class: "muted small" }, COPY.needsInternet)),
      attributionLine(creditUrl(recipe)),
    ));
    // Focus the heading when the page first appears, not when the page is painted again for the same drink.
    if (!focusedOnce) { focusedOnce = true; root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true }); }
    // Learn which non-alcoholic picks exist (for the alternative link) without blocking the page or repainting it.
    if (needsProbe) {
      probedAlt = true;
      void getPicks().catch(() => undefined).then(() => { if (ctx.alive() && altLine.isConnected) fillAlt(bestAlt()); });
    }
  }

  const load = async (): Promise<void> => {
    stopRate();
    root.replaceChildren(h("h1", { tabindex: "-1" }, "Loading recipe…"), skeletonCards(1));
    const fromList = knownRecipe(id);
    if (fromList) { await render(fromList); return; }
    try {
      const r = await lookupDrink(id);
      if (ctx.alive()) await render(r);
    } catch (e) {
      if (!ctx.alive()) return;
      const f = e instanceof ApiFailure ? e : null;
      await favourites.load();
      const saved = favourites.list().find((x) => x.id === id)?.recipe;
      if (saved && f?.kind !== "not_found") { await render(saved); return; }
      const retry = button("Try again", "btn btn-primary", "refresh", () => { void load(); });
      let card: HTMLElement;
      if (f?.kind === "not_found") card = statusCard("empty", "Not found", COPY.drinkNotFound, [linkButton("Back to Home", "/", "btn btn-primary")]);
      else if (f?.kind === "offline") card = statusCard("offline", "Not saved yet", COPY.drinkOfflineMiss, [button("Back", "btn btn-secondary", undefined, () => history.back())]);
      else if (f?.kind === "rate_limited") { const r = rateLimitedCard(COPY.rateLimited, f.retryAfter, () => { void load(); }); stopRate = r.stop; card = r.el; }
      else card = statusCard("error", "Couldn't load this drink", COPY.error, [retry]);
      root.replaceChildren(h("h1", { tabindex: "-1" }, "Recipe"), card);
      root.querySelector<HTMLElement>("h1")?.focus();
    }
  };
  void load();
  return root;
};
