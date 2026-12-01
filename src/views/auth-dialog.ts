// Hosts the sign-in sheet (src/auth) in a native <dialog> opened with showModal():
// role dialog, aria-modal, inert background, Escape cancels, Cancel is top-left (inside the sheet),
// focus returns to the opener. One sheet at a time (AC-NAV-4). The sheet code loads on first use.
import { h } from "../lib/dom";
import type { AuthReason } from "../auth";
import { announceAuthChanged } from "./header-account";
import { OPEN_SIGN_IN_EVENT, type OpenSignInDetail } from "../shared/contracts/mount";

export type SheetMode = "sign-in" | "sign-up" | "reauth";

export interface OpenSheetOptions {
  /** Why we're asking; shown under the sheet title (copy auth.reason.*). */
  reason?: AuthReason;
  /** Called once when the sheet closes: true if the person signed in, false if they cancelled. */
  onDone?: (signedIn: boolean) => void;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusables(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => !el.hidden && el.getClientRects().length > 0);
}

/**
 * Open the sheet. `returnFocus` is asked for the element to focus when the sheet closes (the opener may have
 * been replaced when sign-in succeeds and the screen re-renders).
 */
export async function openAuthSheet(mode: SheetMode, returnFocus: () => HTMLElement | null, opts: OpenSheetOptions = {}): Promise<void> {
  if (document.querySelector("dialog[open]")) { opts.onDone?.(false); return; }
  const { mountAuth } = await import("../auth");
  if (document.querySelector("dialog[open]")) { opts.onDone?.(false); return; }
  let signedIn = false;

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

  const sheet = mountAuth(holder, { mode, ...(opts.reason ? { reason: opts.reason } : {}), onCancel: () => dialog.close(), onSignedIn: () => { signedIn = true; dialog.close(); } });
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
    if (signedIn) announceAuthChanged();
    returnFocus()?.focus();
    opts.onDone?.(signedIn);
  });

  dialog.showModal();
  holder.querySelector<HTMLElement>(".auth-title")?.focus();
}

/** Open the sign-in sheet for a reason and resolve true once signed in, false if cancelled (or not possible). */
export function promptSignIn(reason: AuthReason, returnFocus: () => HTMLElement | null = () => document.getElementById("main")): Promise<boolean> {
  return new Promise((ok) => {
    void openAuthSheet("sign-in", returnFocus, { reason, onDone: ok }).catch(() => ok(false));
  });
}

/** Map the shared event's reason to a sheet mode and a reason line (src/shared/contracts/mount.ts). */
export function sheetFor(reason: OpenSignInDetail["reason"]): { mode: SheetMode; reason?: AuthReason } {
  if (reason === "reauth") return { mode: "reauth" };
  if (reason === "expired") return { mode: "sign-in", reason: "sessionExpired" };
  return { mode: "sign-in", reason: "agents" };
}

/**
 * Other screens (the Agents page) dispatch OPEN_SIGN_IN_EVENT on window to ask for the sheet. We say we handled it
 * (preventDefault), open one sheet, return focus with detail.returnFocus() and call detail.done(signedIn) exactly once.
 */
export function listenForSignInRequests(): void {
  window.addEventListener(OPEN_SIGN_IN_EVENT, (e) => {
    const d = (e as CustomEvent<OpenSignInDetail | undefined>).detail;
    if (!d || typeof d.done !== "function") return;
    e.preventDefault();
    let finished = false;
    const done = (ok: boolean) => { if (finished) return; finished = true; try { d.done(ok); } catch { /* the caller's problem */ } };
    const { mode, reason } = sheetFor(d.reason);
    const focusBack = () => { try { return d.returnFocus() ?? document.getElementById("main"); } catch { return document.getElementById("main"); } };
    void openAuthSheet(mode, focusBack, { ...(reason ? { reason } : {}), onDone: done }).catch(() => done(false));
  });
}
