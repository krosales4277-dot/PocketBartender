// Header sign-in spot (every screen except /auth/*): a "Sign in" pill when signed out, an account button when signed in.
// The auth client loads lazily, so the first paint reads the stored session synchronously (UI hint only; functions never trust it).
import { h } from "../lib/dom";
import { COPY } from "./copy";
import { openAuthSheet } from "./auth-dialog";

export const AUTH_CHANGED_EVENT = "pb:auth-changed";

/** True when this build has public sign-in config (a cheap hint; the real check is getAuth()). */
export function authConfiguredHint(): boolean {
  return Boolean(import.meta.env.VITE_SUPABASE_URL && import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
}

function storedKey(): string | null {
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (k && /^sb-.+-auth-token$/.test(k)) return k;
    }
  } catch { /* storage blocked */ }
  return null;
}

/** Email of the session stored on this device, "" if signed in without an email, null if signed out. */
export function storedEmail(): string | null {
  const key = storedKey();
  if (!key) return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const v = JSON.parse(raw) as { user?: { email?: unknown } } | null;
    if (!v || typeof v !== "object" || !v.user) return null;
    return typeof v.user.email === "string" ? v.user.email : "";
  } catch { return null; }
}

export function announceAuthChanged(): void { window.dispatchEvent(new Event(AUTH_CHANGED_EVENT)); }

export interface HeaderAccount { el: HTMLElement }

export function buildHeaderAccount(): HeaderAccount {
  const pill = h("button", { type: "button", class: "btn btn-primary header-signin" }, COPY.signIn);
  const initial = h("span", { class: "header-initial", "aria-hidden": "true" }, "");
  const account = h("a", { class: "icon-btn header-account", href: "/settings#account", hidden: true }, initial);
  const el = h("div", { class: "header-auth" }, pill, account);

  pill.addEventListener("click", () => {
    void openAuthSheet("sign-in", () => (!pill.hidden && pill.isConnected ? pill : account)).catch(() => undefined);
  });

  const paint = (email: string | null): void => {
    const signedIn = email !== null;
    pill.hidden = signedIn;
    account.hidden = !signedIn;
    if (signedIn) {
      initial.textContent = (email.trim().charAt(0) || "?").toUpperCase();
      account.setAttribute("aria-label", email ? COPY.accountButton(email) : COPY.accountButtonNoEmail);
    }
  };
  paint(storedEmail());

  let subscribed = false;
  const refresh = async (): Promise<void> => {
    try {
      const { getAuth } = await import("../lib/supabase");
      const auth = getAuth();
      if (!auth) { paint(null); return; }
      const { data } = await auth.getSession();
      paint(data.session ? (data.session.user.email ?? "") : null);
      if (!subscribed) {
        subscribed = true;
        // No awaits in this callback (auth-js holds a lock while it runs).
        auth.onAuthStateChange((_event, session) => { paint(session ? (session.user.email ?? "") : null); });
      }
    } catch { paint(storedEmail()); }
  };
  window.addEventListener(AUTH_CHANGED_EVENT, () => { paint(storedEmail()); void refresh(); });
  window.addEventListener("storage", (e) => { if (e.key === null || /^sb-.+-auth-token$/.test(e.key)) paint(storedEmail()); });
  // Signed in on this device: confirm the session (and refresh an expired token) once the page is idle.
  if (storedEmail() !== null) void refresh();
  return { el };
}
