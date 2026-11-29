// Hosts the sign-in sheet (src/auth) in a native <dialog> opened with showModal():
// role dialog, aria-modal, inert background, Escape cancels, Cancel is top-left (inside the sheet),
// focus returns to the opener. One sheet at a time (AC-NAV-4). The sheet code loads on first use.
import { h } from "../lib/dom";

export type SheetMode = "sign-in" | "sign-up";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden && el.getClientRects().length > 0);
}

/**
 * Open the sheet. `returnFocus` is asked for the element to focus when the sheet closes (the opener may have
 * been replaced when sign-in succeeds and the screen re-renders).
 */
export async function openAuthSheet(mode: SheetMode, returnFocus: () => HTMLElement | null): Promise<void> {
  if (document.querySelector("dialog[open]")) return;
  const { mountAuth } = await import("../auth");
  if (document.querySelector("dialog[open]")) return;

  const holder = h("div", { class: "sheet-body" });
  const dialog = h("dialog", { class: "sheet", "aria-modal": "true" }, h("span", { class: "sheet-grabber", "aria-hidden": "true" }), holder);
  document.body.append(dialog);

  // The sheet swaps its content per mode; keep aria-labelledby pointing at the current title.
  const label = () => {
    const title = holder.querySelector<HTMLElement>(".auth-title");
    if (!title) return;
    title.id = "auth-sheet-title";
    dialog.setAttribute("aria-labelledby", "auth-sheet-title");
  };
  const observer = new MutationObserver(label);
  observer.observe(holder, { childList: true, subtree: true });

  const sheet = mountAuth(holder, { mode, onCancel: () => dialog.close(), onSignedIn: () => dialog.close() });
  label();

  dialog.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const items = focusables(dialog);
    const first = items[0];
    const last = items[items.length - 1];
    if (!first || !last) return;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === dialog)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && active === last) { e.preventDefault(); first.focus(); }
  });
  dialog.addEventListener("close", () => {
    observer.disconnect();
    sheet.destroy();
    dialog.remove();
    returnFocus()?.focus();
  });

  dialog.showModal();
  holder.querySelector<HTMLElement>(".auth-title")?.focus();
}
