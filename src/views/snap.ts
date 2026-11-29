import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { announce } from "../lib/announce";
import { bar, displayName } from "../lib/bar";
import { postVision, ApiFailure } from "../lib/api";
import { preparePhoto, splitByConfidence, type PreparedPhoto } from "../lib/photo";
import { isSignedIn } from "../lib/session";
import { navigate } from "../lib/router";
import { button, openSheet, rateLimitedCard, statusCard } from "./components";
import { chipList } from "./bar";
import { ingredientCombobox } from "./combobox";
import { promptSignIn } from "./auth-dialog";
import { snapSession } from "./snap-session";
import { COPY } from "./copy";
import type { View } from "./types";

export const snapView: View = (ctx) => {
  const root = h("div", {});
  const stage = h("div", {});
  const status = h("p", { class: "visually-hidden", role: "status" });
  let photo: PreparedPhoto | null = null;
  let thumbUrl: string | null = null;
  let abort: AbortController | null = null;
  let stopRate = () => undefined as void;
  ctx.onLeave(() => { abort?.abort(); stopRate(); if (thumbUrl) URL.revokeObjectURL(thumbUrl); photo = null; });

  const camera = h("input", { type: "file", accept: "image/*", capture: "environment", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });
  const library = h("input", { type: "file", accept: "image/*", class: "visually-hidden", tabindex: "-1", "aria-hidden": "true" });

  const clearThumb = () => { if (thumbUrl) URL.revokeObjectURL(thumbUrl); thumbUrl = null; };
  const thumb = (cls = "snap-thumb") => thumbUrl ? h("img", { class: cls, src: thumbUrl, alt: "Your photo", width: "96", height: "96" }) : null;

  async function openPicker(input: HTMLInputElement): Promise<void> {
    if (!navigator.onLine) { showHero(); return; }
    if (!(await isSignedIn())) {
      const ok = await promptSignIn("photo", () => stage.querySelector<HTMLElement>("button") ?? root);
      if (!ok || !ctx.alive()) return;
      // After sign-in the picker opens without another tap only while the browser still counts the tap as recent.
      // No userActivation API (older Safari): try anyway, and still show the note in case the picker didn't open.
      const active = navigator.userActivation?.isActive;
      if (active !== false) input.click();
      if (active !== true) showHero(true);
      return;
    }
    input.click();
  }

  /** `signedInNote`: after sign-in the picker may not have opened, so say what to do next (visible, not only spoken) and focus Snap. */
  function showHero(signedInNote = false): void {
    status.textContent = signedInNote ? COPY.snapSignedInNote : "";
    const offline = !navigator.onLine;
    const snapBtn = button(COPY.snapAction, "btn btn-primary btn-block btn-tall", "camera", () => { void openPicker(camera); });
    const chooseBtn = button(COPY.snapChoose, "btn btn-secondary btn-block", undefined, () => { void openPicker(library); });
    snapBtn.disabled = offline; chooseBtn.disabled = offline;
    const reasonId = "snap-offline-reason";
    if (offline) { snapBtn.setAttribute("aria-describedby", reasonId); chooseBtn.setAttribute("aria-describedby", reasonId); }
    const typeBtn = button(COPY.typeAction, "btn btn-secondary btn-block", undefined, () => showConfirm([], false));
    stage.replaceChildren(h("section", { class: "hero", "aria-labelledby": "snap-hero" }, h("div", { class: "hero-inner" },
      svgIcon("camera", "l", "hero-icon"), h("h2", { id: "snap-hero" }, COPY.snapAction),
      h("p", {}, COPY.snapIntro),
      signedInNote ? h("p", { class: "field-note" }, svgIcon("check", "s"), COPY.snapSignedInNote) : null,
      snapBtn, chooseBtn, typeBtn,
      offline ? h("p", { id: reasonId, class: "field-note" }, svgIcon("cloud-off", "s"), COPY.snapOffline, " ", h("a", { href: "/bar" }, "Use My bar")) : null,
      h("p", { class: "muted small" }, svgIcon("info", "s"), COPY.snapPrivacy))));
    if (signedInNote) snapBtn.focus();
  }

  async function analyse(retried = false): Promise<void> {
    if (!photo) return;
    abort = new AbortController();
    const cancel = button("Cancel", "btn btn-secondary", undefined, () => { abort?.abort(); photo = null; clearThumb(); showHero(); root.querySelector<HTMLElement>("h1")?.focus(); });
    const line = h("p", { class: "analysing" }, svgIcon("spinner", "m", "spin"), COPY.snapAnalysing);
    // The page's one persistent status node says it (a node created with its text already in it is often not read).
    status.textContent = COPY.snapAnalysing;
    stage.replaceChildren(h("section", { class: "status-card" }, thumb(), line, h("p", { class: "muted small" }, COPY.snapPrivacy), h("div", { class: "actions" }, cancel)));
    cancel.focus();
    try {
      const res = await postVision({ mode: "bar", image: { mediaType: "image/jpeg", data: photo.base64 } }, abort.signal);
      if (!ctx.alive()) return;
      if (res.items.length === 0) { showFailure("empty"); return; }
      const { selected, maybe } = splitByConfidence(res.items);
      showConfirm(selected, true, maybe);
    } catch (e) {
      if (!ctx.alive() || (e instanceof DOMException && e.name === "AbortError")) return;
      const f = e instanceof ApiFailure ? e : null;
      if (f?.kind === "unauthorized" && !retried) {
        const ok = await promptSignIn("sessionExpired", () => root);
        if (ok && ctx.alive()) { await analyse(true); return; }
        showFailure("signin"); return;
      }
      if (f?.kind === "rate_limited") { showFailure("rate", f.retryAfter); return; }
      if (f?.kind === "budget") { showFailure("budget"); return; }
      if (f?.kind === "bad_photo") { showFailure("bad"); return; }
      if (f?.kind === "offline") { showFailure("offline"); return; }
      showFailure("failed");
    }
  }

  type Fail = "empty" | "bad" | "failed" | "rate" | "budget" | "offline" | "signin";
  function showFailure(kind: Fail, retryAfter: number | null = null): void {
    status.textContent = "";
    const again = button("Try another photo", "btn btn-primary", "camera", () => { photo = null; clearThumb(); showHero(); void openPicker(camera); });
    const type = button("Type ingredients", "btn btn-secondary", undefined, () => showConfirm([], false));
    let card: HTMLElement;
    if (kind === "rate") {
      const r = rateLimitedCard(COPY.snapRateLimited, retryAfter, () => { void analyse(); }, "Try again");
      stopRate = r.stop; card = r.el;
      card.prepend(...[thumb()].filter((x): x is HTMLImageElement => x !== null));
      card.querySelector(".actions")?.append(type);
    } else {
      const msg = kind === "empty" ? COPY.snapEmpty : kind === "bad" ? COPY.snapBadPhoto : kind === "budget" ? COPY.snapBudget : kind === "offline" ? COPY.snapOffline : kind === "signin" ? COPY.snapSignInReason : COPY.snapFailed;
      const retry = kind === "failed" ? button("Try again", "btn btn-primary", "refresh", () => { void analyse(); }) : again;
      card = statusCard(kind === "empty" ? "empty" : "error", kind === "empty" ? "Nothing found" : "Couldn't read the photo", msg, kind === "budget" ? [type] : [retry, type]);
    }
    stage.replaceChildren(card);
    card.querySelector<HTMLElement>("h2")?.focus();
  }

  function showConfirm(detected: string[], fromPhoto: boolean, unsure: string[] = []): void {
    status.textContent = "";
    clearThumb();
    photo = null; // the photo is gone once we have the list
    const items = [...new Set([...detected, ...bar.names()])];
    const save = h("input", { type: "checkbox", id: "snap-save", class: "check-input" });
    const list = h("div", {});
    const maybeHost = h("div", {});
    const paintMaybe = () => {
      const left = unsure.filter((n) => !items.includes(n));
      if (left.length === 0) { maybeHost.replaceChildren(); return; }
      maybeHost.replaceChildren(h("p", { class: "muted", id: "maybe-title" }, COPY.snapMaybe),
        h("ul", { class: "chips", "aria-labelledby": "maybe-title" }, ...left.map((n) => {
          const b = button(`Add ${displayName(n)}`, "btn btn-secondary", "plus", () => { items.push(n); announce(`Added ${displayName(n)}`); paint(); });
          b.setAttribute("aria-pressed", "false");
          return h("li", {}, b);
        })));
    };
    const paint = () => {
      paintMaybe();
      list.replaceChildren(items.length ? chipList(items, (n) => { items.splice(items.indexOf(n), 1); announce(`Removed ${displayName(n)}`); paint(); }) : h("p", { class: "muted" }, "No ingredients yet. Add what you have."));
      show.disabled = items.length === 0;
    };
    const show = button(COPY.snapShow, "btn btn-primary btn-block", undefined, () => {
      snapSession.items = [...items];
      const go = () => navigate("/results");
      if (save.checked) void Promise.all(items.map((n) => bar.add(n))).then(go); else go();
    });
    const add = button(COPY.snapAdd, "btn btn-secondary", "plus");
    add.addEventListener("click", () => {
      openSheet("Add ingredient", (body, close) => {
        const combo = ingredientCombobox({ has: (n) => items.includes(n), onAdd: (n) => { if (items.includes(n)) return false; items.push(n); paint(); return true; } });
        body.append(combo.el, h("div", { class: "actions" }, button("Done", "btn btn-primary", undefined, close)));
        queueMicrotask(() => combo.input.focus());
      }, { returnFocus: add });
    });
    stage.replaceChildren(h("section", { class: "section", "aria-labelledby": "confirm-title" },
      h("h2", { id: "confirm-title", tabindex: "-1" }, COPY.snapConfirmTitle),
      h("p", { class: "muted" }, fromPhoto ? COPY.snapConfirmHint : "Type what you have, then see what you can make."),
      list, maybeHost, h("div", { class: "actions" }, add),
      h("label", { class: "check-row", for: "snap-save" }, save, h("span", {}, COPY.snapSave)), show));
    paint();
    stage.querySelector<HTMLElement>("#confirm-title")?.focus();
  }

  async function onFile(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    try {
      photo = await preparePhoto(file);
      clearThumb();
      thumbUrl = URL.createObjectURL(photo.blob);
      await analyse();
    } catch { showFailure("bad"); }
  }
  camera.addEventListener("change", () => { void onFile(camera); });
  library.addEventListener("change", () => { void onFile(library); });

  root.append(h("h1", { tabindex: "-1" }, "Snap"), status, stage, camera, library);
  showHero();
  return root;
};
