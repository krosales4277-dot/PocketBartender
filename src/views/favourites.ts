import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar } from "../lib/bar";
import { byFilter, exportFavourites, favourites, parseFavouritesBackup, type FavFilter } from "../lib/favourites";
import { lookupDrink } from "../lib/api";
import { loadPrefs } from "../lib/prefs";
import { button, drinkCard, linkButton, segmented, skeletonCards, statusCard } from "./components";
import { rankRecipes, staplesFor } from "./ranking";
import { COPY } from "./copy";
import { showToast } from "./toast";
import { downloadJson, pickTextFile } from "./files";
import type { View } from "./types";

export const favouritesView: View = (ctx) => {
  const root = h("div", {});
  const list = h("div", { class: "stack" });
  let filter: FavFilter = "all";
  let painted = false;
  const resolving = new Set<string>();
  const failed = new Set<string>();

  const removeButton = (id: string, name: string) => {
    const rm = h("button", { type: "button", class: "icon-btn", "aria-label": COPY.favRemove(name) }, svgIcon("x", "m"));
    rm.addEventListener("click", () => {
      void favourites.remove(id).then((prev) => {
        announce(COPY.favRemoved(name));
        showToast({ kind: "info", text: COPY.favRemoved(name), action: { label: "Undo", icon: "undo", run: () => { if (prev) void favourites.put(prev); } }, minMs: 15000 });
      });
    });
    return rm;
  };

  /** A saved id whose recipe isn't on this device yet: a placeholder while we look it up, a plain row if we couldn't. */
  const unresolvedRow = (id: string): HTMLElement => {
    const waiting = !failed.has(id);
    const name = COPY.favUnresolved(id);
    return h("article", { class: "drink-card compact" },
      h("div", { class: "thumb photo-tile" }, svgIcon("glass", "l")),
      h("div", { class: "card-body" },
        h("h3", { class: "card-title" }, h("a", { href: `/drink/${encodeURIComponent(id)}`, class: "card-name" }, name)),
        waiting ? h("p", { class: "muted small", role: "status" }, COPY.loading) : h("p", { class: "muted small" }, COPY.favUnresolvedHint)),
      removeButton(id, name));
  };

  const paint = async () => {
    if (!painted) list.replaceChildren(skeletonCards(2));
    await Promise.all([favourites.load(), bar.load()]);
    if (!ctx.alive()) return;
    const prefs = await loadPrefs();
    if (!ctx.alive()) return;
    painted = true;
    const all = favourites.list();
    // Ids restored from a backup have no recipe yet: look them up (the service worker keeps them for offline).
    for (const f of all) if (!f.recipe && !resolving.has(f.id)) {
      resolving.add(f.id);
      void lookupDrink(f.id).then((r) => favourites.put({ ...f, recipe: r })).catch(() => { failed.add(f.id); if (ctx.alive()) void paint(); });
    }
    const shown = byFilter(all, filter);
    list.replaceChildren();
    if (all.length === 0) { list.append(statusCard("empty", "No favourites yet", COPY.favScreenEmpty, [linkButton("Find a drink", "/", "btn btn-primary")])); return; }
    if (shown.length === 0) { list.append(statusCard("empty", "Nothing here", COPY.favEmptyFiltered(filter === "alcoholic" ? "alcoholic" : "non-alcoholic"))); return; }
    const recipes = shown.flatMap((f) => (f.recipe ? [f.recipe] : []));
    const ranked = rankRecipes(recipes, bar.names(), prefs.staples);
    const order = new Map(recipes.map((r, i) => [r.id, i]));
    ranked.sort((a, b) => (order.get(a.recipe.id) ?? 0) - (order.get(b.recipe.id) ?? 0));
    for (const i of ranked) {
      list.append(drinkCard(i.recipe, { bar: bar.names(), staples: staplesFor(prefs.staples), match: i.match }, "compact", removeButton(i.recipe.id, i.recipe.name)));
    }
    for (const f of shown) if (!f.recipe) list.append(unresolvedRow(f.id));
  };
  ctx.onLeave(favourites.subscribe(() => { if (ctx.alive()) void paint(); }));

  const seg = segmented<FavFilter>("fav-filter", "Show", [{ value: "all", label: "All" }, { value: "alcoholic", label: "Alcoholic" }, { value: "non-alcoholic", label: "Non-alcoholic" }], "all", (v) => { filter = v; void paint(); });
  const exp = button("Export favourites", "btn btn-secondary", undefined, () => downloadJson("pocket-bartender-favourites.json", exportFavourites(favourites.list())));
  const imp = button("Import favourites", "btn btn-secondary", undefined, () => {
    void pickTextFile().then(async (text) => {
      if (text === null) return;
      const rows = parseFavouritesBackup(text);
      if (!rows) { announce(COPY.favImportBad); showToast({ kind: "error", text: COPY.favImportBad }); return; }
      for (const r of rows) if (!favourites.has(r.id)) await favourites.put({ id: r.id, savedAt: r.savedAt, recipe: null });
      announce(COPY.favImported(rows.length));
      showToast({ kind: "success", text: COPY.favImported(rows.length) });
    });
  });
  root.append(h("h1", { tabindex: "-1" }, "Favourites"), seg, list, h("div", { class: "actions" }, exp, imp), h("p", { class: "muted small" }, COPY.favLocal));
  void paint();
  return root;
};
