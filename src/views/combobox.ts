// Ingredient combobox (visual-spec 4.6): text input + listbox + Add button. Used on My bar and in the Snap "Add ingredient" sheet.
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar, displayName, resolveInput, suggestions } from "../lib/bar";
import { nextId } from "./components";
import { COPY } from "./copy";

export interface ComboOptions {
  /** Called with the canonical lower-case name. Return false when it was a duplicate. */
  onAdd: (name: string) => Promise<boolean> | boolean;
  /** Duplicate check for the live message. */
  has: (name: string) => boolean;
}

export function ingredientCombobox(opts: ComboOptions): { el: HTMLElement; input: HTMLInputElement } {
  const inputId = nextId("combo-in");
  const listId = nextId("combo-list");
  const input = h("input", { id: inputId, class: "input", type: "text", role: "combobox", autocomplete: "off", autocapitalize: "none", spellcheck: "false",
    "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": listId, maxlength: "60" });
  const list = h("ul", { id: listId, class: "listbox", role: "listbox", "aria-label": "Suggestions", hidden: true });
  const addBtn = h("button", { type: "button", class: "btn btn-secondary" }, svgIcon("plus", "m"), "Add");
  const note = h("p", { class: "field-note", role: "status" });
  const extra = h("div", { class: "actions" });
  let active = -1;
  let options: string[] = [];

  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); active = -1; };
  const paintActive = () => {
    list.querySelectorAll("li").forEach((li, i) => li.setAttribute("aria-selected", i === active ? "true" : "false"));
    if (active >= 0) input.setAttribute("aria-activedescendant", `${listId}-${active}`); else input.removeAttribute("aria-activedescendant");
  };
  const showMapping = () => {
    const r = resolveInput(input.value);
    note.replaceChildren();
    extra.replaceChildren();
    if (r.kind === "ok" && r.mappedFrom) note.append(svgIcon("check", "s"), COPY.barMapped(displayName(r.name)));
  };
  const open = () => {
    options = suggestions(input.value);
    list.replaceChildren(...options.map((o, i) => {
      const li = h("li", { id: `${listId}-${i}`, role: "option", "aria-selected": "false", class: "option" }, displayName(o));
      li.addEventListener("pointerdown", (e) => { e.preventDefault(); void commit(o); });
      return li;
    }));
    const show = options.length > 0;
    list.hidden = !show;
    input.setAttribute("aria-expanded", String(show));
    active = -1;
  };
  async function commit(text: string, force = false): Promise<void> {
    const r = resolveInput(text);
    note.replaceChildren();
    extra.replaceChildren();
    if (r.kind === "empty") return;
    let name: string;
    if (r.kind === "unknown" && !force && navigator.onLine) {
      note.append(svgIcon("info", "s"), COPY.barNoMatch(r.text));
      if (r.closest) {
        const yes = h("button", { type: "button", class: "btn btn-secondary" }, COPY.barDidYouMean(displayName(r.closest)));
        yes.addEventListener("click", () => { void commit(r.closest ?? ""); });
        extra.append(yes);
      }
      const anyway = h("button", { type: "button", class: "btn btn-tertiary" }, `Add "${r.text}" anyway`);
      anyway.addEventListener("click", () => { void commit(r.text, true); });
      extra.append(anyway);
      return;
    }
    name = r.kind === "ok" ? r.name : r.kind === "unknown" ? r.text.toLowerCase() : "";
    if (!name) return;
    if (opts.has(name)) { const msg = COPY.barDuplicate(displayName(name)); note.append(svgIcon("info", "s"), msg); announce(msg); return; }
    const added = await opts.onAdd(name);
    if (!added) { const msg = COPY.barDuplicate(displayName(name)); note.append(svgIcon("info", "s"), msg); announce(msg); return; }
    announce(`Added ${displayName(name)}`);
    if (r.kind === "ok" && r.mappedFrom) note.append(svgIcon("check", "s"), COPY.barMapped(displayName(name)));
    input.value = "";
    close();
    input.focus();
  }

  input.addEventListener("input", () => { showMapping(); open(); });
  input.addEventListener("blur", () => window.setTimeout(close, 120));
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && options.length) { e.preventDefault(); if (list.hidden) open(); active = Math.min(active + 1, options.length - 1); paintActive(); }
    else if (e.key === "ArrowUp" && options.length) { e.preventDefault(); active = Math.max(active - 1, 0); paintActive(); }
    else if (e.key === "Escape" && !list.hidden) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === "Enter") { e.preventDefault(); const pick = active >= 0 ? options[active] : undefined; void commit(pick ?? input.value); }
  });
  addBtn.addEventListener("click", () => { void commit(input.value); input.focus(); });

  const offline = navigator.onLine ? null : h("p", { class: "field-note" }, svgIcon("info", "s"), COPY.barOfflineSuggest);
  const el = h("div", { class: "combo" },
    h("label", { for: inputId, class: "label" }, COPY.barAddLabel),
    h("div", { class: "combo-row" }, h("div", { class: "combo-field" }, input, list), addBtn),
    note, extra, offline);
  return { el, input };
}
