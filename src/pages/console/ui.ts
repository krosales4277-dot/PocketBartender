// Shared console UI pieces: status cards (visual-spec 4.13), status chip (4.16), small icons, navigation,
// and the sign-in hand-off to the app shell. All text goes through textContent (h()), never HTML.
import { h, icon } from "../../lib/dom";
import { getSession, isAuthConfigured } from "../../lib/supabase";
import type { ProposalStatus } from "../../shared/contracts/console";
import { OPEN_SIGN_IN_EVENT, type OpenSignInDetail } from "../../shared/contracts/mount";
import type { Failure } from "./api";
import { COPY } from "./copy";

export const ICON = {
  check: ["M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"],
  alert: ["M1 21h22L12 2zm12-3h-2v-2h2zm0-4h-2v-4h2z"],
  info: ["M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16z"],
  clock: ["M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.2 3.2.8-1.3-4.5-2.7z"],
  x: ["M19 6.4 17.6 5 12 10.6 6.4 5 5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12z"],
  file: ["M6 2h8l6 6v14H6zm7 1.5V9h5.5z"],
  cog: ["M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1L15 3h-4l-.3 2.9a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.4 7.4 0 0 0 1.7 1L11 21h4l.3-2.9a7.4 7.4 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"],
  plus: ["M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z"],
  edit: ["M3 17.2V21h3.8l11-11-3.8-3.8zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8z"],
  trash: ["M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z"],
  send: ["M2 21 23 12 2 3v7l15 2-15 2z"],
  stop: ["M6 6h12v12H6z"],
  chevronDown: ["M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z"],
  back: ["M15.4 7.4 14 6l-6 6 6 6 1.4-1.4L10.8 12z"],
} as const;

export const ic = (name: keyof typeof ICON, cls = "con-icon") => {
  const svg = icon([...ICON[name]]);
  svg.setAttribute("class", cls);
  return svg;
};

/** In-app navigation: push the URL and let the app shell re-render (it listens to popstate). */
export function navigate(path: string): void {
  history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

export type CardVariant = "error" | "info" | "clock" | "offline" | "cog" | "checking" | "empty";

/** Inline status card (visual-spec 4.13). The heading can take focus when the card replaces the page. */
export function statusCard(opts: { variant: CardVariant; title: string; body?: string; actions?: HTMLElement[]; alert?: boolean }): HTMLElement {
  const iconName: keyof typeof ICON = opts.variant === "error" ? "alert" : opts.variant === "clock" ? "clock" : opts.variant === "cog" ? "cog" : "info";
  const heading = h("h2", { class: "con-card-title", tabindex: "-1" }, opts.title);
  return h("section", { class: `con-status con-status-${opts.variant}`, role: opts.alert ? "alert" : "status" },
    opts.variant === "checking" ? h("span", { class: "con-spinner", "aria-hidden": "true" }) : ic(iconName, "con-icon con-icon-l"),
    h("div", { class: "con-status-text" }, heading, opts.body ? h("p", {}, opts.body) : null,
      opts.actions?.length ? h("div", { class: "con-actions" }, ...opts.actions) : null));
}

export function button(label: string, kind: "primary" | "secondary" | "text" | "danger", onClick: () => void, attrs: Record<string, string | boolean | undefined> = {}): HTMLButtonElement {
  const b = h("button", { type: "button", class: `con-btn con-btn-${kind}`, ...attrs }, label);
  b.addEventListener("click", onClick);
  return b;
}

const CHIP_ICON: Record<ProposalStatus, keyof typeof ICON> = { pending: "clock", approving: "clock", committed: "check", rejected: "x", conflict: "alert", error: "alert" };

/** Status chip (4.16): icon + word, never colour alone. */
export function statusChip(status: ProposalStatus): HTMLElement {
  return h("span", { class: `con-chip con-chip-${status}` },
    status === "approving" ? h("span", { class: "con-spinner con-spinner-s", "aria-hidden": "true" }) : ic(CHIP_ICON[status]),
    COPY.proposal.status[status]);
}

// ---------- sign-in hand-off ----------
// The event and its detail are the shared contract in src/shared/contracts/mount.ts (OPEN_SIGN_IN_EVENT).
// The shell calls preventDefault() to say it handled it and done(signedIn) when the sheet closes.

/** Ask the shell for the sign-in sheet; resolves true when the person signed in. */
export function requestSignIn(reason: OpenSignInDetail["reason"], returnFocus: () => HTMLElement | null): Promise<boolean> {
  return new Promise((resolve) => {
    let settled = false;
    const done = (signedIn: boolean) => {
      if (!settled) {
        settled = true;
        resolve(signedIn);
      }
    };
    const ev = new CustomEvent<OpenSignInDetail>(OPEN_SIGN_IN_EVENT, { detail: { reason, returnFocus, done }, cancelable: true });
    window.dispatchEvent(ev);
    if (ev.defaultPrevented) return;
    // Fallback while the shell doesn't handle the event: open the shared sheet directly and watch it close.
    void fallbackSignIn(returnFocus).then(done, () => done(false));
  });
}

async function fallbackSignIn(returnFocus: () => HTMLElement | null): Promise<boolean> {
  const before = (await getSession())?.access_token ?? null;
  const { openAuthSheet } = await import("../../views/auth-dialog");
  await openAuthSheet("sign-in", returnFocus);
  const dialog = document.querySelector("dialog[open]");
  if (dialog) await new Promise<void>((r) => dialog.addEventListener("close", () => r(), { once: true }));
  const after = (await getSession())?.access_token ?? null;
  return after !== null && after !== before;
}

// ---------- gate ----------
export type GateState = "ok" | "not_configured" | "signed_out";

/** Client-side first checks (configured? signed in?). The server still decides access on every call. */
export async function clientGate(): Promise<GateState> {
  if (!isAuthConfigured()) return "not_configured";
  return (await getSession()) ? "ok" : "signed_out";
}

/** A full-page card for a failure that blocks the page. `retry` re-runs the page. */
export function failureCard(f: Failure, retry: () => void, signIn: () => void): HTMLElement {
  switch (f.kind) {
    case "disabled":
      return statusCard({ variant: "cog", title: COPY.disabled });
    case "approve_disabled":
      return statusCard({ variant: "cog", title: COPY.approve.disabled });
    case "not_configured":
      return statusCard({ variant: "cog", title: COPY.notConfigured });
    case "signed_out":
    case "reauth":
      return statusCard({ variant: "info", title: COPY.signedOut, actions: [button(COPY.signIn, "primary", signIn)] });
    case "forbidden": {
      const home = h("a", { href: "/", class: "con-btn con-btn-secondary" }, COPY.backHome);
      return statusCard({ variant: "info", title: COPY.notAllowed, actions: [home] });
    }
    case "offline":
      return statusCard({ variant: "offline", title: COPY.offline, actions: [button(COPY.tryAgain, "secondary", retry)] });
    case "rate_limited":
      return statusCard({ variant: "clock", title: COPY.rateLimited, actions: [button(COPY.tryAgain, "secondary", retry)] });
    case "budget":
      return statusCard({ variant: "info", title: f.message || COPY.chat.budget });
    default:
      return statusCard({ variant: "error", title: COPY.checkFailed, actions: [button(COPY.tryAgain, "secondary", retry)], alert: true });
  }
}

/**
 * Keep a CSS custom property on <html> equal to `el`'s rendered height (border box, px), so page padding and
 * scroll-padding clear a fixed bar of any height (text zoom, wrapped reason lines). Removed again when the
 * element leaves the page or `signal` aborts, so the token default applies elsewhere.
 */
export function trackHeight(el: HTMLElement, prop: "--actionbar-height" | "--composer-height", signal: AbortSignal): void {
  if (typeof ResizeObserver === "undefined" || signal.aborted) return;
  const rootStyle = document.documentElement.style;
  const ro = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const box = entry.borderBoxSize?.[0];
      const height = box ? box.blockSize : el.getBoundingClientRect().height;
      // A removed bar (e.g. after Approve) reports 0: fall back to the token default.
      if (el.isConnected && height > 0) rootStyle.setProperty(prop, `${Math.ceil(height)}px`);
      else rootStyle.removeProperty(prop);
    }
  });
  ro.observe(el);
  signal.addEventListener("abort", () => {
    ro.disconnect();
    rootStyle.removeProperty(prop);
  }, { once: true });
}

export function focusHeading(root: HTMLElement): void {
  root.querySelector<HTMLElement>("h1, .con-card-title")?.focus();
}
