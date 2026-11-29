// Small DOM helpers shared by the sign-in sheet and the /auth/* landing pages.
// DOM APIs and textContent only (no innerHTML, ESLint enforces it). Styling: src/auth/auth.css (token variables,
// docs/design/visual-spec.md §7 J1–J9). Accessibility rules (Wren):
//   * The live region is rendered from the start and never display:none, so screen readers hear every update.
//   * Field errors: the field gets focus, aria-invalid and aria-describedby → the error. They are NOT also put in
//     the live region (that would announce them twice). Form-level messages go to the live region.
//   * Busy: the active button keeps focus (aria-disabled, not disabled), shows the busy label from copy.md
//     (auth.busy.*) and aria-busy; every other action in the sheet is locked until the request ends.
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import googleG from "./google-g.png";
import { COPY, type UiError } from "./messages";

let seq = 0;
const uid = (base: string) => `pb-auth-${base}-${++seq}`;

export interface Field {
  wrap: HTMLDivElement;
  input: HTMLInputElement;
  setError(text: string | null): void;
}

/** Labelled input with an optional hint, an error line (icon + text) and, for passwords, a Show password toggle. */
export function field(opts: {
  label: string; type: "email" | "password"; autocomplete: string; value?: string; readOnly?: boolean; hint?: string;
}): Field {
  const id = uid("input");
  const errId = `${id}-err`;
  const hintId = `${id}-hint`;
  const input = h("input", {
    id, name: opts.type === "email" ? "email" : "password", type: opts.type, autocomplete: opts.autocomplete,
    class: "auth-input", spellcheck: "false", autocapitalize: "none",
    inputmode: opts.type === "email" ? "email" : undefined,
    readonly: opts.readOnly, "aria-describedby": opts.hint ? hintId : undefined,
  });
  if (opts.value) input.value = opts.value;
  const errText = h("span", {});
  const err = h("p", { id: errId, class: "auth-field-error", hidden: true });
  err.append(svgIcon("alert", "s"), errText);

  const control = h("div", { class: "auth-input-wrap" }, input);
  if (opts.type === "password") {
    // 44×44 icon button at the trailing edge. The name stays "Show password"; aria-pressed carries the state.
    // The name is visually hidden TEXT (not aria-label), so getByLabel("Password") still finds only the input.
    const toggle = h("button", { type: "button", class: "auth-toggle", "aria-pressed": "false", "aria-controls": id });
    const eye = svgIcon("eye", "m");
    const eyeOff = svgIcon("eye-off", "m");
    eyeOff.classList.add("auth-hidden");
    toggle.append(eye, eyeOff, h("span", { class: "visually-hidden" }, COPY.showPassword));
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.setAttribute("aria-pressed", String(show));
      eye.classList.toggle("auth-hidden", show);
      eyeOff.classList.toggle("auth-hidden", !show);
    });
    control.append(toggle);
    control.classList.add("has-toggle");
  }

  const wrap = h("div", { class: "auth-field" },
    h("label", { for: id, class: "auth-label" }, opts.label),
    opts.hint ? h("p", { id: hintId, class: "auth-hint" }, opts.hint) : null,
    control, err);

  const setError = (text: string | null) => {
    errText.textContent = text ?? "";
    err.hidden = !text;
    const describedBy = [opts.hint ? hintId : "", text ? errId : ""].filter(Boolean).join(" ");
    if (describedBy) input.setAttribute("aria-describedby", describedBy);
    else input.removeAttribute("aria-describedby");
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  return { wrap, input, setError };
}

export type Tone = "error" | "ok" | "info";
export interface LiveRegion {
  el: HTMLParagraphElement;
  say(text: string | null, tone?: Tone): void;
}

/** Polite live region for form-level messages. Always in the layout (empty when there is nothing to say). */
export function liveRegion(): LiveRegion {
  const el = h("p", { class: "auth-status", role: "status", "aria-live": "polite", tabindex: "-1" });
  return {
    el,
    say(text, tone = "info") {
      el.replaceChildren();
      el.classList.toggle("is-error", tone === "error" && !!text);
      el.classList.toggle("is-ok", tone === "ok" && !!text);
      if (!text) return;
      if (tone === "error") el.append(svgIcon("alert", "s"));
      else if (tone === "ok") el.append(svgIcon("check", "s"));
      el.append(h("span", {}, text));
    },
  };
}

/** Field error: next to the field, focus moves there (aria-describedby carries the text). Form error: live region. */
export function showError(e: UiError, fields: { email?: Field | undefined; password?: Field | undefined }, live: LiveRegion): void {
  const f = e.target === "email" ? fields.email : e.target === "password" ? fields.password : undefined;
  if (f) {
    f.setError(e.text);
    f.input.focus();
  } else {
    live.say(e.text, "error");
  }
}

/** A button whose label can be swapped for a busy label without losing its width or focus. */
export function button(text: string, cls: string, type: "button" | "submit" = "button"): HTMLButtonElement {
  return h("button", { type, class: cls }, h("span", { class: "auth-btn-label" }, text));
}

function setLabel(b: HTMLButtonElement, text: string): void {
  const span = b.querySelector<HTMLElement>(".auth-btn-label");
  if (span) span.textContent = text;
  else b.textContent = text;
}

function labelOf(b: HTMLButtonElement): string {
  return b.querySelector<HTMLElement>(".auth-btn-label")?.textContent ?? b.textContent ?? "";
}

/**
 * One busy lock per sheet or page. While locked, every action button inside `root` (except Cancel and the
 * password toggles) is aria-disabled and ignores clicks and form submits; the active button shows `busyLabel`
 * with a spinner and aria-busy. Returns an unlock function.
 */
export interface BusyLock {
  readonly busy: boolean;
  lock(active: HTMLButtonElement, busyLabel: string, form?: HTMLFormElement): () => void;
}

export function busyLock(root: HTMLElement): BusyLock {
  let busy = false;
  // Capture phase: runs before the button's or form's own listeners and stops them while busy.
  root.addEventListener("click", (e) => {
    const b = (e.target as Element | null)?.closest?.("button");
    if (busy && b && b.getAttribute("aria-disabled") === "true") { e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);
  root.addEventListener("submit", (e) => { if (busy) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);

  return {
    get busy() { return busy; },
    lock(active, busyLabel, form) {
      busy = true;
      const original = labelOf(active);
      const locked = [...root.querySelectorAll<HTMLButtonElement>("button:not(.auth-cancel):not(.auth-toggle)")]
        .filter((b) => b.getAttribute("aria-disabled") !== "true");
      for (const b of locked) b.setAttribute("aria-disabled", "true");
      active.setAttribute("aria-busy", "true");
      const spinner = svgIcon("spinner", "s", "auth-spin");
      active.prepend(spinner);
      setLabel(active, busyLabel);
      form?.setAttribute("aria-busy", "true");
      let done = false;
      return () => {
        if (done) return;
        done = true;
        busy = false;
        for (const b of locked) b.removeAttribute("aria-disabled");
        active.removeAttribute("aria-busy");
        spinner.remove();
        setLabel(active, original);
        form?.removeAttribute("aria-busy");
      };
    },
  };
}

/**
 * Continue with Google, per Google's sign-in branding guidelines
 * (https://developers.google.com/identity/branding-guidelines, read 2026-11-29): the standard colour "G" (never
 * monochrome, fixed size, not redrawn), fill/stroke/text colours from the guidelines (tokens --google-bg/-fg/
 * -border: light #FFFFFF/#747775/#1F1F1F, dark #131314/#8E918F/#E3E3E3), text "Continue with Google".
 * google-g.png is Google's own vector G from the official download bundle
 * (https://developers.google.com/static/identity/images/signin-assets.zip, "Android + Web/SVG/Light/
 * Theme=Light, Show text=No, Shape=Square"), with only the button circle removed, rasterised at 80×80 with
 * a transparent background (it compares to Google's own @4x PNG within ~1/255 per channel). A PNG rather than
 * inline SVG because the official G uses an inline-styled conic gradient that CSP style-src 'self' would block.
 */
export function googleButton(onClick: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", class: "auth-google" });
  b.append(h("img", { class: "auth-google-g", src: googleG, alt: "", width: "20", height: "20", decoding: "async" }),
    h("span", { class: "auth-btn-label" }, "Continue with Google"));
  b.addEventListener("click", onClick);
  return b;
}

export function divider(): HTMLElement {
  return h("p", { class: "auth-divider", "aria-hidden": "true" }, h("span", {}, "or"));
}

export function linkButton(text: string, onClick: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", class: "auth-link-btn" }, text);
  b.addEventListener("click", onClick);
  return b;
}

/** Wrap a promise so a hung network call becomes an error after `ms` (design: spinner ≤ 10 s). */
export function withTimeout<T>(p: Promise<T>, ms: number, signal?: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { status: 0 })), ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); reject(Object.assign(new Error("aborted"), { name: "AbortError" })); }, { once: true });
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e); });
  });
}
