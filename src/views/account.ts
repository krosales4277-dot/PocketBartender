// Settings > Account: sign in / create account (sheet), or the signed-in email and Sign out.
// The auth client and sheet load lazily, so the app shell stays small and works with no Supabase config.
import { h } from "../lib/dom";
import { COPY } from "./copy";
import { announceAuthChanged } from "./header-account";
import { openAuthSheet, type SheetMode } from "./auth-dialog";

let stopListening: (() => void) | null = null;

const NOT_SET_UP = "Sign-in isn't set up yet. You can still use everything that doesn't need an account.";

export function accountSection(): HTMLElement {
  const heading = h("h2", { id: "account-title", tabindex: "-1" }, "Account");
  const body = h("div", {}, h("p", { class: "muted" }, "Loading…"));
  const status = h("p", { class: "visually-hidden", role: "status" });
  const section = h("section", { class: "card", id: "account", "aria-labelledby": "account-title" }, heading, body, h("p", { class: "muted small" }, COPY.deleteSoon), status);

  stopListening?.();
  stopListening = null;
  let cancelled = false;
  stopListening = () => { cancelled = true; };

  const signedOut = (): void => {
    const buttons = (["sign-in", "sign-up"] as const).map((mode: SheetMode) => {
      const b = h("button", { type: "button", class: mode === "sign-in" ? "btn btn-primary" : "btn btn-secondary" },
        mode === "sign-in" ? "Sign in" : "Create account");
      b.addEventListener("click", () => {
        void openAuthSheet(mode, () => (b.isConnected ? b : heading));
      });
      return b;
    });
    body.replaceChildren(
      h("p", {}, "Sign in to use the photo scan and to keep your account on this device."),
      h("div", { class: "actions" }, ...buttons),
    );
  };

  const signedIn = (email: string, signOut: () => Promise<void>): void => {
    const out = h("button", { type: "button", class: "btn btn-secondary" }, "Sign out");
    // aria-disabled (not disabled) so keyboard focus stays on the button while we sign out.
    out.addEventListener("click", () => {
      if (out.getAttribute("aria-disabled") === "true") return;
      out.setAttribute("aria-disabled", "true");
      out.textContent = COPY.signingOut;
      status.textContent = COPY.signingOut;
      void signOut().then(() => {
        announceAuthChanged();
        status.textContent = "You've signed out on this device.";
        heading.focus();
      }).catch(() => {
        out.removeAttribute("aria-disabled");
        out.textContent = "Sign out";
        status.textContent = "Something went wrong. Try again.";
      });
    });
    body.replaceChildren(
      h("p", {}, "Signed in as ", h("strong", { class: "account-email" }, email)),
      h("div", { class: "actions" }, out),
      h("p", { class: "muted small" }, "Signs you out on this device. Your bar and favourites stay on this device."),
    );
  };

  void import("../lib/supabase").then(async ({ getAuth, signOutHere }) => {
    if (cancelled) return;
    const auth = getAuth();
    if (!auth) { body.replaceChildren(h("p", {}, NOT_SET_UP)); return; }
    const show = (email: string | null | undefined, has: boolean) => {
      if (cancelled) return;
      if (has) signedIn(email ?? "your account", signOutHere); else signedOut();
    };
    const { data } = await auth.getSession().catch(() => ({ data: { session: null } }));
    show(data.session?.user.email, !!data.session);
    // Keep the section in step with sign-in and sign-out (also from another tab). No awaits in this callback.
    const { data: sub } = auth.onAuthStateChange((_event, session) => show(session?.user.email, !!session));
    const previous = stopListening;
    stopListening = () => { previous?.(); sub.subscription.unsubscribe(); };
    if (cancelled) sub.subscription.unsubscribe();
  }).catch(() => { if (!cancelled) body.replaceChildren(h("p", {}, NOT_SET_UP)); });

  return section;
}
