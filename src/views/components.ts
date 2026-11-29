// Shared building blocks: status cards, skeletons, alcohol label, score ring, drink cards, segmented control, sheets.
// Built from tokens only (src/styles/app.css). No innerHTML and no inline styles (CSP).
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { alcoholLabel, scoreBand, type RankedMatch } from "../lib/match";
import { reasons, type Reason } from "../lib/reasons";
import { toDrinkRecord, type Recipe } from "../shared/contracts/drinks";
import { favourites } from "../lib/favourites";
import { displayName } from "../lib/bar";
import { BAND_LABEL, COPY, reasonText } from "./copy";
import { showToast } from "./toast";

// ---- tiny helpers -------------------------------------------------------------------------------
let uid = 0;
export const nextId = (prefix: string): string => `${prefix}-${++uid}`;

export function button(label: string, cls = "btn btn-secondary", icon?: string, onClick?: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", class: cls }, icon ? svgIcon(icon, "m") : null, label);
  if (onClick) b.addEventListener("click", onClick);
  return b;
}

export function linkButton(label: string, href: string, cls = "btn btn-secondary", icon?: string): HTMLAnchorElement {
  return h("a", { href, class: cls }, icon ? svgIcon(icon, "m") : null, label);
}

/** Outbound link (D5): new tab, noopener noreferrer, says it opens elsewhere, external-link icon. Never fetched by the app. */
export function externalLink(text: string, url: string, hint: string = COPY.opensBrowser, mode: "visible" | "hidden" | "none" = "visible", host = true): HTMLAnchorElement {
  const a = h("a", { href: url, target: "_blank", rel: "noopener noreferrer", class: "ext-link" },
    text,
    mode === "visible" ? ` (${hint})` : null,
    mode === "hidden" ? h("span", { class: "visually-hidden" }, ` (${hint})`) : null,
    " ", svgIcon("external-link", "s"));
  if (host) a.append(h("span", { class: "ext-host" }, ` ${new URL(url).hostname.replace(/^www\./, "")}`));
  return a;
}

/** Drop null/false children so a list can be passed to replaceChildren(). */
export const compact = (...x: (Node | null | undefined | false)[]): Node[] => x.filter((n): n is Node => !!n);

export const skeleton = (cls = ""): HTMLElement => h("div", { class: `skeleton ${cls}`.trim(), "aria-hidden": "true" });

export function skeletonCards(n = 3): HTMLElement {
  const wrap = h("div", { class: "stack", role: "status", "aria-busy": "true" }, h("span", { class: "visually-hidden" }, COPY.loading));
  for (let i = 0; i < n; i++) wrap.append(h("div", { class: "card skeleton-card", "aria-hidden": "true" }, skeleton("sk-photo"), skeleton("sk-line"), skeleton("sk-line short")));
  return wrap;
}

export type StatusKind = "empty" | "error" | "rate" | "offline" | "info";
const STATUS_ICON: Record<StatusKind, string> = { empty: "glass", error: "alert", rate: "clock", offline: "cloud-off", info: "info" };

/** Inline status card (visual-spec 4.13): icon, heading (focus target), body, actions. */
export function statusCard(kind: StatusKind, heading: string, body: string, actions: HTMLElement[] = []): HTMLElement {
  const card = h("section", { class: `status-card status-${kind}`, role: kind === "error" ? "alert" : "status" },
    h("div", { class: "status-head" }, svgIcon(STATUS_ICON[kind], "l"), h("h2", { tabindex: "-1" }, heading)),
    h("p", {}, body),
    actions.length ? h("div", { class: "actions" }, ...actions) : null);
  return card;
}

/** Rate-limited card: countdown only when the server sent Retry-After (announced every 15 s); the button waits until zero. */
export function rateLimitedCard(message: string, retryAfter: number | null, onRetry: () => void, label = "Try again"): { el: HTMLElement; stop: () => void } {
  const retry = button(label, "btn btn-primary", "refresh", onRetry);
  const wait = h("p", { class: "muted" });
  const el = statusCard("rate", "Please wait a moment", message, [retry]);
  let timer = 0;
  let left = retryAfter ?? 0;
  const paint = () => {
    retry.disabled = left > 0;
    wait.textContent = left > 0 ? COPY.rateLimitedWait(left) : "";
    if (left > 0 && left % 15 === 0) announce(COPY.rateLimitedWait(left));
  };
  if (left > 0) {
    el.insertBefore(wait, el.querySelector(".actions"));
    paint();
    timer = window.setInterval(() => { left -= 1; paint(); if (left <= 0) window.clearInterval(timer); }, 1000);
  }
  return { el, stop: () => window.clearInterval(timer) };
}

// ---- alcohol label, score ring ------------------------------------------------------------------
export function alcoholBadge(strAlcoholic: string | null): HTMLElement {
  const l = alcoholLabel(strAlcoholic);
  const icons = l.kind === "alcoholic" ? [svgIcon("glass", "s")] : l.kind === "non-alcoholic" ? [svgIcon("leaf", "s")] : [svgIcon("leaf", "s"), svgIcon("glass", "s")];
  return h("span", { class: `alc-label alc-${l.kind}` }, ...icons, l.text);
}

const SVG_NS = "http://www.w3.org/2000/svg";
/** Ring with the number inside; the number is aria-hidden and the sentence is visually hidden text (read once). */
export function scoreBadge(display: number): HTMLElement {
  const band = scoreBand(display);
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 44 44");
  svg.setAttribute("class", "ring");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("focusable", "false");
  const track = document.createElementNS(SVG_NS, "circle");
  const value = document.createElementNS(SVG_NS, "circle");
  for (const c of [track, value]) { c.setAttribute("cx", "22"); c.setAttribute("cy", "22"); c.setAttribute("r", "19"); c.setAttribute("fill", "none"); c.setAttribute("stroke-width", "4"); }
  track.setAttribute("class", "ring-track");
  value.setAttribute("class", `ring-value ring-${band}`);
  value.setAttribute("pathLength", "100");
  value.setAttribute("stroke-dasharray", `${display} 100`);
  value.setAttribute("stroke-linecap", "round");
  value.setAttribute("transform", "rotate(-90 22 22)");
  svg.append(track, value);
  return h("span", { class: "score" }, svg, h("span", { class: "score-num", "aria-hidden": "true" }, String(display)),
    h("span", { class: "visually-hidden" }, COPY.scoreSr(display, BAND_LABEL[band])));
}

/** The band as a word, so the score never relies on the ring colour. aria-hidden: scoreBadge already reads "Score N out of 100, Great match". */
export function bandChip(display: number, long = false): HTMLElement {
  const band = scoreBand(display);
  return h("span", { class: `band-chip band-${band}`, "aria-hidden": "true" }, long ? `${display}, ${BAND_LABEL[band]} match` : BAND_LABEL[band]);
}

/** TheCocktailDB credit (K4): the text from COPY.attribution with the name as a link to `url`. */
export function attributionLine(url = "https://www.thecocktaildb.com/"): HTMLElement {
  const name = "TheCocktailDB";
  const lead = COPY.attribution.endsWith(name) ? COPY.attribution.slice(0, -name.length) : `${COPY.attribution} `;
  const a = externalLink(name, url, COPY.opensBrowser, "hidden", false);
  return h("p", { class: "attribution" }, lead, a);
}

/** Without a scored bar nothing is "missing", so coverage reasons are left out (they would read as "you have 0 of N"). */
export function visibleReasons(list: readonly Reason[], scored: boolean): Reason[] {
  return scored ? [...list] : list.filter((r) => r.key !== "allHave" && r.key !== "missingOne" && r.key !== "missingFew" && r.key !== "substitution");
}

// ---- drink card ---------------------------------------------------------------------------------
export interface CardContext {
  /** Names in My bar (empty: no score). */
  bar: readonly string[];
  staples: readonly string[];
  source?: "classics" | "popular";
  /** Non-alcoholic recipes available in the same list, for "Try a non-alcoholic pick". */
  nonAlcoholic?: readonly Recipe[];
  /** Score line and "missing" detail. */
  match?: RankedMatch;
}

function requiredList(m: RankedMatch): string {
  const optional = new Set(m.optional.map((n) => n.toLowerCase()));
  return m.required.map((n) => displayName(n.toLowerCase())).concat([...optional].map((n) => `${displayName(n)} (${COPY.optional})`)).join(", ");
}

export function haveLine(m: RankedMatch): HTMLElement {
  const total = m.required.length;
  const got = m.have.length + m.substitutions.length;
  if (!m.scored) return h("p", { class: "card-line" }, svgIcon("info", "s"), COPY.needs(requiredList(m)));
  if (m.missing.length === 0) return h("p", { class: "card-line card-have" }, svgIcon("check", "s"), `${COPY.haveOf(got, total)}. ${COPY.canMake}`);
  return h("p", { class: "card-line" }, svgIcon("minus-circle", "s"), `${COPY.haveOf(got, total)}. ${COPY.missing(m.missing.map((n) => displayName(n.toLowerCase())).join(", "))}`);
}

export function favouriteButton(recipe: Recipe, cls = "icon-btn fav-btn"): HTMLButtonElement {
  const b = h("button", { type: "button", class: cls });
  const paint = () => {
    const on = favourites.has(recipe.id);
    b.setAttribute("aria-pressed", on ? "true" : "false");
    b.setAttribute("aria-label", on ? COPY.favRemove(recipe.name) : COPY.favAdd(recipe.name));
    b.replaceChildren(svgIcon(on ? "heart-fill" : "heart", "l"));
  };
  paint();
  void favourites.load().then(paint);
  b.addEventListener("click", () => {
    void favourites.toggle(recipe).then((on) => {
      paint();
      if (on) announce(`Saved ${recipe.name} to favourites`);
      else {
        announce(COPY.favRemoved(recipe.name));
        showToast({ kind: "info", text: COPY.favRemoved(recipe.name), action: { label: "Undo", icon: "undo", run: () => { void favourites.add(recipe); } }, minMs: 15000 });
      }
    });
  });
  // Cards are rebuilt often: drop this listener lazily once the button has left the page.
  const stop = favourites.subscribe(() => { if (!b.isConnected) stop(); else paint(); });
  return b;
}

export function photo(recipe: Recipe, cls: string, size: "small" | "medium" = "small"): HTMLElement {
  if (!recipe.image) return h("div", { class: `${cls} photo-tile` }, svgIcon("glass", "l"));
  const img = h("img", { class: cls, src: `${recipe.image}/${size}`, alt: recipe.name, loading: "lazy", crossorigin: "anonymous", width: size === "small" ? "200" : "350", height: size === "small" ? "200" : "350" });
  img.addEventListener("error", () => img.replaceWith(h("div", { class: `${cls} photo-tile`, role: "img", "aria-label": recipe.name }, svgIcon("glass", "l"))), { once: true });
  return img;
}

/** Full card (Home picks, Results) or compact card (favourites). */
export function drinkCard(recipe: Recipe, ctx: CardContext, variant: "full" | "compact" = "full", extra?: HTMLElement): HTMLElement {
  const m = ctx.match;
  const rs: Reason[] = visibleReasons(reasons(toDrinkRecord(recipe), ctx.bar, { staples: ctx.staples, ...(ctx.source ? { source: ctx.source } : {}) }), m?.scored === true);
  const nameLink = h("a", { href: `/drink/${encodeURIComponent(recipe.id)}`, class: "card-name" }, recipe.name);
  const label = alcoholBadge(recipe.alcoholic);
  const kind = alcoholLabel(recipe.alcoholic).kind;
  const alt = kind === "alcoholic" ? (ctx.nonAlcoholic ?? []).find((r) => r.id !== recipe.id) : undefined;

  const card = h("article", { class: `drink-card ${variant}` });
  const heart = favouriteButton(recipe, variant === "full" ? "icon-btn fav-btn on-photo" : "icon-btn fav-btn");

  const meta: HTMLElement[] = [];
  if (m?.scored) meta.push(scoreBadge(m.display), bandChip(m.display));
  meta.push(label);

  if (variant === "compact") {
    card.append(
      photo(recipe, "thumb"),
      h("div", { class: "card-body" },
        h("h3", { class: "card-title" }, nameLink),
        h("div", { class: "card-meta" }, ...meta),
      ),
      extra ?? heart,
    );
    return card;
  }

  const body = h("div", { class: "card-body" });
  const whyId = nextId("why");
  body.append(h("h3", { class: "card-title" }, nameLink), heart);
  if (m) body.append(haveLine(m));
  body.append(h("div", { class: "card-meta" }, ...meta));
  if (m && !m.scored) body.append(h("p", { class: "card-line" }, h("a", { href: "/bar" }, COPY.scoreNoBar)));
  if (rs[0]) body.append(h("p", { class: "card-reason" }, svgIcon("check", "s"), reasonText(rs[0])));
  if (rs.length > 1) {
    const list = h("ul", { class: "reasons", id: whyId, hidden: true }, ...rs.slice(1).map((r) => h("li", {}, svgIcon("check", "s"), reasonText(r))));
    const toggle = h("button", { type: "button", class: "disclosure", "aria-expanded": "false", "aria-controls": whyId }, COPY.why, svgIcon("chevron-down", "s"));
    toggle.addEventListener("click", () => {
      const open = toggle.getAttribute("aria-expanded") !== "true";
      toggle.setAttribute("aria-expanded", String(open));
      list.hidden = !open;
    });
    body.append(toggle, list);
  }
  if (kind === "optional") body.append(h("p", { class: "card-line" }, svgIcon("leaf", "s"), COPY.worksWithout));
  if (alt) body.append(h("a", { href: `/drink/${encodeURIComponent(alt.id)}`, class: "card-alt" }, COPY.nonAlcPick));
  card.append(photo(recipe, "card-photo", "medium"), body);
  return card;
}

// ---- segmented control (radio group) ------------------------------------------------------------
export interface Segment<T extends string> { value: T; label: string }

export function segmented<T extends string>(name: string, label: string, options: readonly Segment<T>[], initial: T, onChange: (v: T) => void): HTMLElement {
  const group = h("div", { class: "segmented", role: "radiogroup", "aria-label": label });
  const inputs: HTMLInputElement[] = [];
  for (const o of options) {
    const id = nextId("seg");
    const input = h("input", { type: "radio", name, id, value: o.value, class: "visually-hidden" });
    input.checked = o.value === initial;
    input.addEventListener("change", () => { if (input.checked) onChange(o.value); });
    inputs.push(input);
    group.append(input, h("label", { for: id }, svgIcon("check", "s"), o.label));
  }
  // Native radios already give arrow-key selection and one tab stop.
  return group;
}

// ---- sheet (short tasks) ------------------------------------------------------------------------
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface SheetHandle { close(): void; el: HTMLDialogElement }

/** A bottom sheet in a native <dialog>: Cancel top-left, Escape closes, focus returns to the opener. One at a time. */
export function openSheet(title: string, build: (body: HTMLElement, close: () => void) => void, opts: { returnFocus?: HTMLElement | null; onClose?: () => void } = {}): SheetHandle | null {
  if (document.querySelector("dialog[open]")) return null;
  const titleId = nextId("sheet-title");
  const body = h("div", { class: "sheet-content" });
  const cancel = h("button", { type: "button", class: "btn btn-tertiary sheet-cancel" }, "Cancel");
  const dialog = h("dialog", { class: "sheet", "aria-modal": "true", "aria-labelledby": titleId },
    h("span", { class: "sheet-grabber", "aria-hidden": "true" }),
    cancel, h("h2", { id: titleId, tabindex: "-1", class: "sheet-title" }, title), body);
  const opener = opts.returnFocus ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null);
  const close = () => dialog.close();
  cancel.addEventListener("click", close);
  dialog.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const items = [...dialog.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden && el.getClientRects().length > 0);
    const first = items[0], last = items[items.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && (document.activeElement === first || document.activeElement === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  dialog.addEventListener("close", () => { dialog.remove(); (opener?.isConnected ? opener : document.getElementById("main"))?.focus(); opts.onClose?.(); });
  document.body.append(dialog);
  build(body, close);
  dialog.showModal();
  dialog.querySelector<HTMLElement>(".sheet-title")?.focus();
  return { close, el: dialog };
}

