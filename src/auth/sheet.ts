// The sign-in sheet: one component, seven modes (docs/design/auth-flows.md, docs/design/app-flows.md §9).
//   mountAuth(el, { mode, reason, onSignedIn, onCancel })
// The caller owns the container (a <dialog> sheet, a page card…); this fills it and manages focus inside.
// Modes: sign-in · sign-up · reset (forgot password) · check-email (after sign-up) · reset-sent (after forgot) ·
// resend ("Confirm your email": send the confirmation link again) · reauth (Approve, "Confirm it's you").
// "account" (signed-in state with Sign out) is an extra helper mode for hosts that want it.
// Security: publishable key only (src/lib/supabase.ts), PKCE, sign-up/reset copy identical for known and
// unknown emails, no raw Supabase messages, sign-out on this device only.
import "./auth.css";
import type { GoTrueClient as AuthClient, Session } from "@supabase/auth-js";
import { h } from "../lib/dom";
import { getAuth } from "../lib/supabase";
import { BUSY, COPY, REASONS, messageForError, validateEmail, validateNewPassword, type Reason } from "./messages";
import { redirectUrl, rememberNext } from "./links";
import { busyLock, button, divider, field, googleButton, linkButton, liveRegion, showError, type LiveRegion } from "./ui";

export type AuthMode = "sign-in" | "sign-up" | "reset" | "resend" | "reauth" | "account" | "check-email" | "reset-sent";

export interface MountAuthOptions {
  mode?: AuthMode;
  /** Why we're asking (shown under the title). */
  reason?: Reason;
  /** Prefill the email field (the reauth sheet uses the signed-in email when not given). */
  email?: string;
  /** Path to return to after a Google round trip. Defaults to the current path. */
  returnTo?: string;
  onSignedIn?: (session: Session) => void;
  onSignedOut?: () => void;
  /** When given, a Cancel button is shown (sheets). */
  onCancel?: () => void;
  /** For tests only; defaults to the shared client. */
  auth?: AuthClient | null;
}

export interface AuthSheet {
  setMode(mode: AuthMode): void;
  destroy(): void;
}

const TITLES: Record<AuthMode, string> = {
  "sign-in": COPY.signIn,
  "sign-up": "Create account",
  reset: "Reset password",
  resend: COPY.confirmTitle,
  reauth: COPY.reauthTitle,
  account: "Account",
  "check-email": COPY.checkEmailTitle,
  "reset-sent": COPY.resetSentTitle,
};

const online = () => (typeof navigator === "undefined" ? true : navigator.onLine);
const origin = () => window.location.origin;

export function mountAuth(el: HTMLElement, opts: MountAuthOptions = {}): AuthSheet {
  const auth = opts.auth === undefined ? getAuth() : opts.auth;
  let mode: AuthMode = opts.mode ?? "sign-in";
  let email = opts.email ?? "";
  let destroyed = false;

  const root = h("div", { class: "auth-sheet" });
  el.replaceChildren(root);
  const lock = busyLock(root);
  // Unlock for a Google round trip in flight. If the person comes Back from Google, the browser may restore this
  // page from the back/forward cache with the button still locked on "Opening Google…" (Wren M1): pageshow with
  // persisted = true is that restore, so we unlock. Removed in destroy().
  let googleUnlock: (() => void) | null = null;
  const onPageShow = (e: PageTransitionEvent) => {
    if (!e.persisted || !googleUnlock) return;
    const unlock = googleUnlock;
    googleUnlock = null;
    unlock();
  };
  window.addEventListener("pageshow", onPageShow);

  function header(title: string): HTMLElement[] {
    const nodes: HTMLElement[] = [];
    if (opts.onCancel) {
      const cancel = h("button", { type: "button", class: "auth-link-btn auth-cancel" }, "Cancel");
      cancel.addEventListener("click", () => opts.onCancel?.());
      nodes.push(h("div", { class: "auth-topbar" }, cancel));
    }
    nodes.push(h("h2", { class: "auth-title", tabindex: "-1" }, title));
    return nodes;
  }

  function render(focus: boolean): void {
    if (destroyed) return;
    if (!auth) {
      root.replaceChildren(...header(TITLES["sign-in"]), h("p", { class: "auth-body" }, COPY.notConfigured));
      if (focus) root.querySelector<HTMLElement>(".auth-title")?.focus();
      return;
    }
    const live = liveRegion();
    let body: HTMLElement[];
    switch (mode) {
      case "sign-in": body = signInBody(auth, live, false); break;
      case "reauth": body = signInBody(auth, live, true); break;
      case "sign-up": body = signUpBody(auth, live); break;
      case "reset": body = emailOnlyBody(auth, live, "reset"); break;
      case "resend": body = emailOnlyBody(auth, live, "resend"); break;
      case "check-email": body = sentBody(COPY.checkEmail(email), true); break;
      case "reset-sent": body = sentBody(COPY.resetSent(email), false); break;
      case "account": body = []; void accountBody(auth, live); break;
    }
    const reason = mode === "reauth" ? COPY.reauthBody
      : mode === "resend" ? COPY.resendBody
      : opts.reason && (mode === "sign-in" || mode === "sign-up") ? REASONS[opts.reason] : null;
    root.replaceChildren(...header(TITLES[mode]), ...(reason ? [h("p", { class: "auth-body" }, reason)] : []), live.el, ...body);
    if (focus) root.querySelector<HTMLElement>(".auth-title")?.focus();
  }

  function setMode(next: AuthMode): void {
    mode = next;
    render(true);
  }

  function google(btn: HTMLButtonElement, live: LiveRegion, a: AuthClient): void {
    if (lock.busy) return;
    if (!online()) { live.say(COPY.offline, "error"); return; }
    rememberNext(window.sessionStorage, opts.returnTo ?? window.location.pathname + window.location.search);
    // Locked until the browser leaves for Google; unlocked again only if starting the round trip failed.
    const unlock = lock.lock(btn, COPY.googleOpening);
    googleUnlock = unlock;
    const failed = () => { googleUnlock = null; unlock(); live.say(COPY.googleFailed, "error"); };
    // Default scopes only; we never use Google's own tokens. The browser navigates away on success.
    void a.signInWithOAuth({ provider: "google", options: { redirectTo: redirectUrl(origin(), "callback") } })
      .then(({ error }) => { if (error) failed(); })
      .catch(failed);
  }

  function googleRow(live: LiveRegion, a: AuthClient): HTMLElement[] {
    const g = googleButton(() => google(g, live, a));
    return [g, divider()];
  }

  function signInBody(a: AuthClient, live: LiveRegion, reauth: boolean): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email, readOnly: reauth && !!email });
    const passF = field({ label: "Password", type: "password", autocomplete: "current-password" });
    const submit = button(COPY.signIn, "btn btn-primary auth-wide", "submit");
    const resend = button("Resend link", "btn btn-secondary auth-wide");
    resend.hidden = true;
    const form = h("form", { class: "auth-form", novalidate: true }, emailF.wrap, passF.wrap, submit, resend);
    resend.addEventListener("click", () => { email = emailF.input.value.trim(); setMode("resend"); });

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      emailF.setError(null); passF.setError(null); live.say(null); resend.hidden = true;
      const v = emailF.input.value.trim();
      const bad = validateEmail(v) ?? (passF.input.value ? null : { target: "password" as const, text: COPY.passwordMissing });
      if (bad) { showError(bad, { email: emailF, password: passF }, live); return; }
      if (!online()) { live.say(COPY.offline, "error"); return; }
      email = v;
      const unlock = lock.lock(submit, BUSY.signIn, form);
      a.signInWithPassword({ email: v, password: passF.input.value })
        .then(({ data, error }) => {
          unlock();
          if (error || !data.session) {
            const ui = messageForError(error, online(), reauth ? "reauth" : "sign-in");
            showError(ui, { email: emailF, password: passF }, live);
            resend.hidden = !ui.resend;
            return;
          }
          passF.input.value = "";
          opts.onSignedIn?.(data.session);
        })
        .catch((e: unknown) => { unlock(); showError(messageForError(e, online(), reauth ? "reauth" : "sign-in"), {}, live); });
    });

    // For reauth, prefill the signed-in email so the person only types the password.
    if (reauth && !email) {
      void a.getSession().then(({ data }) => {
        const known = data.session?.user.email;
        if (known && !emailF.input.value) { email = known; emailF.input.value = known; emailF.input.readOnly = true; }
      });
    }

    const nodes: HTMLElement[] = [...googleRow(live, a), form];
    if (!reauth) {
      nodes.push(h("div", { class: "auth-links" },
        linkButton("Forgot password?", () => { email = emailF.input.value.trim(); setMode("reset"); }),
        linkButton("Create account", () => { email = emailF.input.value.trim(); setMode("sign-up"); })));
    }
    return nodes;
  }

  function signUpBody(a: AuthClient, live: LiveRegion): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email });
    const passF = field({ label: "Password", type: "password", autocomplete: "new-password", hint: COPY.passwordRule });
    const submit = button("Create account", "btn btn-primary auth-wide", "submit");
    const form = h("form", { class: "auth-form", novalidate: true }, emailF.wrap, passF.wrap, submit);
    // Inline password rule after the first blur (design: "as they type after first blur").
    let touched = false;
    passF.input.addEventListener("blur", () => { touched = true; passF.setError(validateNewPassword(passF.input.value)?.text ?? null); });
    passF.input.addEventListener("input", () => { if (touched) passF.setError(validateNewPassword(passF.input.value)?.text ?? null); });

    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      emailF.setError(null); passF.setError(null); live.say(null);
      const v = emailF.input.value.trim();
      const bad = validateEmail(v) ?? validateNewPassword(passF.input.value);
      if (bad) { showError(bad, { email: emailF, password: passF }, live); return; }
      if (!online()) { live.say(COPY.offline, "error"); return; }
      email = v;
      const unlock = lock.lock(submit, BUSY.create, form);
      a.signUp({ email: v, password: passF.input.value, options: { emailRedirectTo: redirectUrl(origin(), "confirm") } })
        .then(({ data, error }) => {
          unlock();
          if (error && error.code !== "user_already_exists") {
            // Weak password and rate limits are safe to show; anything else gets generic copy.
            showError(messageForError(error, online()), { email: emailF, password: passF }, live);
            return;
          }
          passF.input.value = "";
          // Confirm email ON: no session until confirmed. Existing emails get the same screen (no enumeration).
          if (data.session) opts.onSignedIn?.(data.session);
          else setMode("check-email");
        })
        .catch((e: unknown) => { unlock(); showError(messageForError(e, online()), {}, live); });
    });

    return [...googleRow(live, a), form,
      h("div", { class: "auth-links" }, linkButton("Already have an account? Sign in", () => { email = emailF.input.value.trim(); setMode("sign-in"); }))];
  }

  function emailOnlyBody(a: AuthClient, live: LiveRegion, kind: "reset" | "resend"): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email });
    const submit = button(kind === "reset" ? "Send reset link" : "Resend link", "btn btn-primary auth-wide", "submit");
    const form = h("form", { class: "auth-form", novalidate: true }, emailF.wrap, submit);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      emailF.setError(null); live.say(null);
      const v = emailF.input.value.trim();
      const bad = validateEmail(v);
      if (bad) { showError(bad, { email: emailF }, live); return; }
      if (!online()) { live.say(COPY.offline, "error"); return; }
      email = v;
      const unlock = lock.lock(submit, BUSY.send, form);
      const call = kind === "reset"
        ? a.resetPasswordForEmail(v, { redirectTo: redirectUrl(origin(), "reset") })
        : a.resend({ type: "signup", email: v, options: { emailRedirectTo: redirectUrl(origin(), "confirm") } });
      call
        .then(({ error }) => {
          unlock();
          // Rate limits and outages are worth telling; otherwise the same message whether or not the account exists.
          if (error && messageForError(error, online()).text === COPY.tooManyTries) { live.say(COPY.tooManyTries, "error"); return; }
          if (error && (error.status ?? 0) >= 500) { live.say(COPY.unavailable, "error"); return; }
          if (kind === "reset") setMode("reset-sent");
          else live.say(COPY.resent, "ok");
        })
        .catch((e: unknown) => { unlock(); showError(messageForError(e, online()), {}, live); });
    });
    return [form, h("div", { class: "auth-links" }, linkButton("Back to sign in", () => { email = emailF.input.value.trim(); setMode("sign-in"); }))];
  }

  /** "Check your email" (after sign-up) and "Reset link sent". No "Open Mail" button (AC-SHEET-7). */
  function sentBody(text: string, afterSignUp: boolean): HTMLElement[] {
    return [
      h("p", { class: "auth-body" }, text),
      h("div", { class: "auth-links" },
        ...(afterSignUp ? [linkButton("Use a different email", () => setMode("sign-up"))] : []),
        linkButton("Back to sign in", () => setMode("sign-in"))),
    ];
  }

  async function accountBody(a: AuthClient, live: LiveRegion): Promise<void> {
    const { data } = await a.getSession().catch(() => ({ data: { session: null } }));
    if (destroyed || mode !== "account") return;
    const session = data.session;
    if (!session) {
      const signIn = button("Sign in or create account", "btn btn-primary auth-wide");
      signIn.addEventListener("click", () => setMode("sign-in"));
      root.append(h("p", { class: "auth-body" }, "You're not signed in."), signIn);
      return;
    }
    // Sign out is a normal secondary button, not red (Wren): it's easy to undo by signing in again.
    const out = button("Sign out", "btn btn-secondary auth-wide");
    out.addEventListener("click", () => {
      if (lock.busy) return;
      const unlock = lock.lock(out, "Signing out…");
      // Local scope: this device only. The access token stays valid until it expires (auth-js signOut JSDoc).
      a.signOut({ scope: "local" })
        .then(() => { unlock(); opts.onSignedOut?.(); render(true); })
        .catch(() => { unlock(); live.say(COPY.generic, "error"); });
    });
    root.append(h("p", { class: "auth-body" }, COPY.signedInAs(session.user.email ?? "your account")), out,
      h("p", { class: "auth-hint" }, COPY.signOutNote));
  }

  render(false);
  return {
    setMode,
    destroy() {
      destroyed = true;
      googleUnlock = null;
      window.removeEventListener("pageshow", onPageShow);
      el.replaceChildren();
    },
  };
}
