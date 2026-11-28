// Small DOM helpers shared by the sign-in sheet and the /auth/* landing pages.
// DOM APIs and textContent only (no innerHTML, ESLint enforces it). Styling: src/auth/auth.css (token variables).
import { h } from "../lib/dom";
import type { UiError } from "./messages";

let seq = 0;
const uid = (base: string) => `pb-auth-${base}-${++seq}`;

export interface Field {
  wrap: HTMLDivElement;
  input: HTMLInputElement;
  setError(text: string | null): void;
}

/** Labelled input with an optional hint and an error line wired through aria-describedby. */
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
  const err = h("p", { id: errId, class: "auth-field-error", hidden: true });
  const wrap = h("div", { class: "auth-field" },
    h("label", { for: id, class: "auth-label" }, opts.label),
    opts.hint ? h("p", { id: hintId, class: "auth-hint" }, opts.hint) : null,
    input, err);

  if (opts.type === "password") {
    const toggle = h("button", { type: "button", class: "auth-link-btn auth-toggle", "aria-pressed": "false", "aria-controls": id }, "Show password");
    toggle.addEventListener("click", () => {
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      toggle.setAttribute("aria-pressed", String(show));
    });
    wrap.append(toggle);
  }

  const setError = (text: string | null) => {
    err.textContent = text ?? "";
    err.hidden = !text;
    const describedBy = [opts.hint ? hintId : "", text ? errId : ""].filter(Boolean).join(" ");
    if (describedBy) input.setAttribute("aria-describedby", describedBy);
    else input.removeAttribute("aria-describedby");
    if (text) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  };
  return { wrap, input, setError };
}

/** Polite live region for form-level messages (errors and confirmations). */
export function liveRegion(): { el: HTMLParagraphElement; say(text: string | null, tone?: "error" | "info"): void } {
  const el = h("p", { class: "auth-status", role: "status", "aria-live": "polite" });
  return {
    el,
    say(text, tone = "info") {
      el.textContent = text ?? "";
      el.classList.toggle("is-error", tone === "error" && !!text);
    },
  };
}

/** Show a mapped error next to the right field (or in the live region) and move focus there. */
export function showError(e: UiError, fields: { email?: Field | undefined; password?: Field | undefined }, live: ReturnType<typeof liveRegion>): void {
  const f = e.target === "email" ? fields.email : e.target === "password" ? fields.password : undefined;
  if (f) {
    f.setError(e.text);
    live.say(e.text, "error");
    f.input.focus();
  } else {
    live.say(e.text, "error");
  }
}

export function setBusy(form: HTMLFormElement, busy: boolean): void {
  form.setAttribute("aria-busy", String(busy));
  for (const b of form.querySelectorAll("button")) b.disabled = busy;
}

export function googleButton(onClick: () => void): HTMLButtonElement {
  const b = h("button", { type: "button", class: "btn btn-secondary auth-wide" }, "Continue with Google");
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
export function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { status: 0 })), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e: unknown) => { clearTimeout(t); reject(e); });
  });
}
