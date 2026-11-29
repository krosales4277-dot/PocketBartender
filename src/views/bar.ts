import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar, displayName, groupItems, GROUPING_THRESHOLD, exportBar, parseBarBackup, type BarItem } from "../lib/bar";
import { loadPrefs, savePrefs } from "../lib/prefs";
import { onStorageFail, storageState } from "../lib/db";
import { navigate } from "../lib/router";
import { button, openSheet } from "./components";
import { ingredientCombobox } from "./combobox";
import { COPY } from "./copy";
import { downloadJson, pickTextFile } from "./files";
import type { View } from "./types";

export function chipList(items: readonly BarItem[] | readonly string[], onRemove?: (name: string) => void): HTMLElement {
  const ul = h("ul", { class: "chips" });
  for (const it of items) {
    const name = typeof it === "string" ? it : it.name;
    const li = h("li", { class: "chip" }, h("span", {}, displayName(name)));
    if (onRemove) {
      const x = h("button", { type: "button", class: "chip-x", "aria-label": `Remove ${displayName(name)}` }, svgIcon("x", "s"));
      x.addEventListener("click", () => onRemove(name));
      li.append(x);
    }
    ul.append(li);
  }
  return ul;
}

export const barView: View = (ctx) => {
  const root = h("div", {});
  const h1 = h("h1", { tabindex: "-1" }, "My bar");
  const count = h("p", { class: "lede" });
  const listHost = h("div", {});
  const storage = h("p", { class: "field-note", role: "status", hidden: true }, svgIcon("alert", "s"), COPY.barStorageFail);
  const showBtn = button(COPY.snapShow, "btn btn-primary", undefined, () => navigate("/results"));
  const stapleId = "staples-switch";
  const staples = h("input", { type: "checkbox", role: "switch", id: stapleId, class: "switch-input" });
  const stapleRow = h("label", { class: "switch-row", for: stapleId }, h("span", {}, COPY.barStaples), staples);

  const combo = ingredientCombobox({
    has: (n) => bar.has(n),
    onAdd: (n) => bar.add(n),
  });

  const paint = () => {
    const items = bar.items();
    count.textContent = COPY.barCount(items.length);
    showBtn.disabled = items.length === 0;
    listHost.replaceChildren();
    if (items.length === 0) {
      const starters = ["gin", "vodka", "lime juice"].map((n) => button(displayName(n), "btn btn-secondary", "plus", () => { void bar.add(n).then(() => announce(`Added ${displayName(n)}`)); }));
      listHost.append(h("section", { class: "status-card status-empty empty-deco" },
        h("div", { class: "status-head" }, svgIcon("glass", "l"), h("h2", {}, "Your bar is empty")),
        h("p", {}, COPY.barEmpty),
        h("div", { class: "actions" }, ...starters),
        h("div", { class: "actions" }, button(COPY.snapAction, "btn btn-secondary", "camera", () => navigate("/snap")))));
      return;
    }
    const remove = (n: string) => { void bar.remove(n).then(() => { announce(`Removed ${displayName(n)}`); combo.input.focus(); }); };
    if (items.length > GROUPING_THRESHOLD) {
      for (const g of groupItems(items)) listHost.append(h("section", { class: "chip-group", "aria-label": g.label }, h("h2", {}, g.label), chipList(g.items, remove)));
    } else listHost.append(chipList(items, remove));
  };

  const unsub = bar.subscribe(paint);
  ctx.onLeave(unsub);
  const offStorage = onStorageFail(() => { storage.hidden = false; });
  ctx.onLeave(offStorage);
  storage.hidden = !storageState().failed;
  void bar.load().then(paint);
  void loadPrefs().then((p) => { staples.checked = p.staples; });
  staples.addEventListener("change", () => { void loadPrefs().then((p) => savePrefs({ ...p, staples: staples.checked })); });
  paint();

  const clear = button("Clear my bar", "btn btn-secondary btn-danger", "trash");
  clear.addEventListener("click", () => {
    openSheet("Clear my bar", (body, close) => {
      const ok = button("Clear my bar", "btn btn-primary", undefined, () => { void bar.clear().then(() => { close(); announce("Your bar was cleared"); }); });
      body.append(h("p", {}, COPY.barClearConfirm), h("div", { class: "actions" }, ok));
    }, { returnFocus: clear });
  });
  const exp = button("Export", "btn btn-secondary", undefined, () => downloadJson("pocket-bartender-bar.json", exportBar(bar.items())));
  const imp = button("Import", "btn btn-secondary", undefined, () => {
    void pickTextFile().then(async (text) => {
      if (text === null) return;
      const names = parseBarBackup(text);
      if (!names) { announce("That file isn't a Pocket Bartender backup. Nothing was changed."); return; }
      for (const n of names) await bar.add(n);
      announce(`Imported ${names.length} items`);
    });
  });

  root.append(h1, count, combo.el, storage, listHost, stapleRow,
    h("div", { class: "actions" }, showBtn, button(COPY.snapAction, "btn btn-secondary", "camera", () => navigate("/snap")), clear),
    h("div", { class: "actions" }, exp, imp),
    h("p", { class: "muted small" }, COPY.barLocal));
  return root;
};
