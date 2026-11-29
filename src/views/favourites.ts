import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar } from "../lib/bar";
import { byFilter, exportFavourites, favourites, parseFavouritesBackup, type FavFilter } from "../lib/favourites";
import { lookupDrink } from "../lib/api";
import { loadPrefs } from "../lib/prefs";
import { button, drinkCard, linkButton, segmented, statusCard } from "./components";
import { rankRecipes } from "./ranking";
import { COPY } from "./copy";
import { showToast } from "./toast";
import { downloadJson, pickTextFile } from "./files";
import type { View } from "./types";

export const favouritesView: View = (ctx) => {
  const root = h("div", {});
  const list = h("div", { class: "stack" });
  let filter: FavFilter = "all";
  const resolving = new Set<string>();

  const paint = async () => {
    await Promise.all([favourites.load(), bar.load()]);
    if (!ctx.alive()) return;
    const prefs = await loadPrefs();
    const all = favourites.list();
    // Ids restored from a backup have no recipe yet: look them up (the service worker keeps them for offline).
    for (const f of all) if (!f.recipe && !resolving.has(f.id)) {
      resolving.add(f.id);
      void lookupDrink(f.id).then((r) => favourites.put({ ...f, recipe: r })).catch(() => undefined);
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
      const rm = h("button", { type: "button", class: "icon-btn", "aria-label": COPY.favRemove(i.recipe.name) }, svgIcon("x", "m"));
      rm.addEventListener("click", () => {
        void favourites.remove(i.recipe.id).then((prev) => {
          announce(COPY.favRemoved(i.recipe.name));
          showToast({ kind: "info", text: COPY.favRemoved(i.recipe.name), action: { label: "Undo", icon: "undo", run: () => { if (prev) void favourites.put(prev); } }, minMs: 15000 });
        });
      });
      list.append(drinkCard(i.recipe, { bar: bar.names(), staples: prefs.staples ? ["ice", "water", "salt", "sugar"] : [], match: i.match }, "compact", rm));
    }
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
      announce(`Imported ${rows.length} favourites`);
    });
  });
  root.append(h("h1", { tabindex: "-1" }, "Favourites"), seg, list, h("div", { class: "actions" }, exp, imp), h("p", { class: "muted small" }, COPY.favLocal));
  void paint();
  return root;
};
