// Toasts (visual-spec 4.15): one at a time, polite status; errors are alerts and stay until closed.
// No action: closes after 8 s. With an action (Undo): stays at least 15 s. Paused while hovered, focused or touched.
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";

export interface ToastOptions {
  kind: "info" | "success" | "warning" | "error";
  text: string;
  action?: { label: string; icon?: string; run: () => void };
  /** Minimum time on screen in ms (Undo uses 15000). */
  minMs?: number;
}

let host: HTMLElement | null = null;
export function setToastHost(el: HTMLElement): void { host = el; }

const ICON = { info: "info", success: "check", warning: "alert", error: "alert" } as const;
let current: { el: HTMLElement; stop: () => void } | null = null;

export function showToast(o: ToastOptions): void {
  if (!host) return;
  current?.stop();
  const el = h("div", { class: `toast toast-${o.kind}`, role: o.kind === "error" ? "alert" : "status" },
    svgIcon(ICON[o.kind], "m"), h("p", {}, o.text));
  let timer = 0;
  let remaining = o.action ? Math.max(o.minMs ?? 15000, 15000) : o.kind === "error" ? 0 : (o.minMs ?? 8000);
  let startedAt = 0;
  const close = () => { window.clearTimeout(timer); el.remove(); document.documentElement.classList.toggle("has-toast", (host?.querySelectorAll(".toast:not([hidden])").length ?? 0) > 0); if (current?.el === el) current = null; };
  const arm = () => { if (remaining <= 0) return; startedAt = Date.now(); timer = window.setTimeout(close, remaining); };
  const pause = () => { if (!timer) return; window.clearTimeout(timer); timer = 0; remaining -= Date.now() - startedAt; };
  const resume = () => { if (!timer && remaining > 0 && el.isConnected) arm(); };
  if (o.action) {
    const a = h("button", { type: "button", class: "toast-action" }, o.action.icon ? svgIcon(o.action.icon, "s") : null, o.action.label);
    a.addEventListener("click", () => { o.action?.run(); close(); });
    el.append(a);
  }
  if (o.action || o.kind === "error") {
    const x = h("button", { type: "button", class: "icon-btn", "aria-label": "Dismiss" }, svgIcon("x", "m"));
    x.addEventListener("click", close);
    el.append(x);
  }
  for (const [ev, fn] of [["pointerenter", pause], ["pointerleave", resume], ["focusin", pause], ["focusout", resume], ["pointerdown", pause], ["pointerup", resume], ["pointercancel", resume]] as const) el.addEventListener(ev, fn);
  host.append(el);
  document.documentElement.classList.add("has-toast");
  current = { el, stop: close };
  arm();
}
