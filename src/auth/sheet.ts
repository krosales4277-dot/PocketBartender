// The sign-in sheet: one component, several modes (docs/design/auth-flows.md, docs/design/app-flows.md §9).
//   mountAuth(el, { mode, reason, onSignedIn, onCancel })
// The caller owns the container (a <dialog> sheet, a page card…); this fills it and manages focus inside.
// Modes: sign-in · sign-up · reset (forgot password) · resend (new confirmation link) · reauth (Approve) ·
// account (signed-in state with Sign out). "check-email" is shown after sign-up.
// Security: publishable key only (src/lib/supabase.ts), PKCE, sign-up/reset copy identical for known and
// unknown emails, no raw Supabase messages, sign-out on this device only.
import "./auth.css";
import type { GoTrueClient as AuthClient, Session } from "@supabase/auth-js";
import { h } from "../lib/dom";
import { getAuth } from "../lib/supabase";
import { COPY, REASONS, messageForError, validateEmail, validateNewPassword, type Reason } from "./messages";
import { redirectUrl, rememberNext } from "./links";
import { divider, field, googleButton, linkButton, liveRegion, setBusy, showError } from "./ui";

export type AuthMode = "sign-in" | "sign-up" | "reset" | "resend" | "reauth" | "account" | "check-email";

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
  "sign-in": "Sign in",
  "sign-up": "Create account",
  reset: "Reset password",
  resend: "Send a new link",
  reauth: COPY.reauthTitle,
  account: "Account",
  "check-email": COPY.checkEmailTitle,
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
      root.replaceChildren(...header("Sign in"), h("p", { class: "auth-body" }, COPY.notConfigured));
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
      case "check-email": body = checkEmailBody(); break;
      case "account": body = []; void accountBody(auth, live); break;
    }
    const reason = mode === "reauth" ? COPY.reauthBody : opts.reason && (mode === "sign-in" || mode === "sign-up") ? REASONS[opts.reason] : null;
    root.replaceChildren(...header(TITLES[mode]), ...(reason ? [h("p", { class: "auth-body" }, reason)] : []), live.el, ...body);
    if (focus) root.querySelector<HTMLElement>(".auth-title")?.focus();
  }

  function setMode(next: AuthMode): void {
    mode = next;
    render(true);
  }

  function google(live: ReturnType<typeof liveRegion>, a: AuthClient): void {
    if (!online()) { live.say(COPY.offline, "error"); return; }
    rememberNext(window.sessionStorage, opts.returnTo ?? window.location.pathname + window.location.search);
    // Default scopes only; we never use Google's own tokens. The browser navigates away on success.
    void a.signInWithOAuth({ provider: "google", options: { redirectTo: redirectUrl(origin(), "callback") } })
      .then(({ error }) => { if (error) live.say(COPY.googleFailed, "error"); })
      .catch(() => live.say(COPY.googleFailed, "error"));
  }

  function signInBody(a: AuthClient, live: ReturnType<typeof liveRegion>, reauth: boolean): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email, readOnly: reauth && !!email });
    const passF = field({ label: "Password", type: "password", autocomplete: "current-password" });
    const submit = h("button", { type: "submit", class: "btn btn-primary auth-wide" }, "Sign in");
    const resend = h("button", { type: "button", class: "btn btn-secondary auth-wide", hidden: true }, "Resend link");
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
      setBusy(form, true);
      a.signInWithPassword({ email: v, password: passF.input.value })
        .then(({ data, error }) => {
          if (error || !data.session) {
            const ui = messageForError(error, online(), reauth ? "reauth" : "sign-in");
            showError(ui, { email: emailF, password: passF }, live);
            resend.hidden = !ui.resend;
            return;
          }
          passF.input.value = "";
          opts.onSignedIn?.(data.session);
        })
        .catch((e: unknown) => showError(messageForError(e, online(), "sign-in"), {}, live))
        .finally(() => setBusy(form, false));
    });

    // For reauth, prefill the signed-in email so the person only types the password.
    if (reauth && !email) {
      void a.getSession().then(({ data }) => {
        const known = data.session?.user.email;
        if (known && !emailF.input.value) { email = known; emailF.input.value = known; emailF.input.readOnly = true; }
      });
    }

    const nodes: HTMLElement[] = [googleButton(() => google(live, a)), divider(), form];
    if (!reauth) {
      nodes.push(h("div", { class: "auth-links" },
        linkButton("Forgot password?", () => { email = emailF.input.value.trim(); setMode("reset"); }),
        linkButton("Create account", () => { email = emailF.input.value.trim(); setMode("sign-up"); })));
    }
    return nodes;
  }

  function signUpBody(a: AuthClient, live: ReturnType<typeof liveRegion>): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email });
    const passF = field({ label: "Password", type: "password", autocomplete: "new-password", hint: COPY.passwordRule });
    const submit = h("button", { type: "submit", class: "btn btn-primary auth-wide" }, "Create account");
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
      setBusy(form, true);
      a.signUp({ email: v, password: passF.input.value, options: { emailRedirectTo: redirectUrl(origin(), "confirm") } })
        .then(({ data, error }) => {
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
        .catch((e: unknown) => showError(messageForError(e, online()), {}, live))
        .finally(() => setBusy(form, false));
    });

    return [googleButton(() => google(live, a)), divider(), form,
      h("div", { class: "auth-links" }, linkButton("Already have an account? Sign in", () => { email = emailF.input.value.trim(); setMode("sign-in"); }))];
  }

  function emailOnlyBody(a: AuthClient, live: ReturnType<typeof liveRegion>, kind: "reset" | "resend"): HTMLElement[] {
    const emailF = field({ label: "Email", type: "email", autocomplete: "email", value: email });
    const submit = h("button", { type: "submit", class: "btn btn-primary auth-wide" }, kind === "reset" ? "Send reset link" : "Send a new link");
    const form = h("form", { class: "auth-form", novalidate: true }, emailF.wrap, submit);
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      emailF.setError(null); live.say(null);
      const v = emailF.input.value.trim();
      const bad = validateEmail(v);
      if (bad) { showError(bad, { email: emailF }, live); return; }
      if (!online()) { live.say(COPY.offline, "error"); return; }
      email = v;
      setBusy(form, true);
      const call = kind === "reset"
        ? a.resetPasswordForEmail(v, { redirectTo: redirectUrl(origin(), "reset") })
        : a.resend({ type: "signup", email: v, options: { emailRedirectTo: redirectUrl(origin(), "confirm") } });
      call
        .then(({ error }) => {
          // Rate limits are worth telling; otherwise the same message whether or not the account exists.
          if (error && messageForError(error, online()).text === COPY.tooManyTries) { live.say(COPY.tooManyTries, "error"); return; }
          if (error && (error.status ?? 0) >= 500) { live.say(COPY.unavailable, "error"); return; }
          live.say(kind === "reset" ? COPY.resetSent(v) : COPY.resent);
        })
        .catch((e: unknown) => showError(messageForError(e, online()), {}, live))
        .finally(() => setBusy(form, false));
    });
    return [form, h("div", { class: "auth-links" }, linkButton("Back to sign in", () => { email = emailF.input.value.trim(); setMode("sign-in"); }))];
  }

  function checkEmailBody(): HTMLElement[] {
    return [
      h("p", { class: "auth-body" }, COPY.checkEmail(email)),
      h("div", { class: "auth-links" },
        linkButton("Use a different email", () => setMode("sign-up")),
        linkButton("Resend link", () => setMode("resend"))),
    ];
  }

  async function accountBody(a: AuthClient, live: ReturnType<typeof liveRegion>): Promise<void> {
    const { data } = await a.getSession().catch(() => ({ data: { session: null } }));
    if (destroyed || mode !== "account") return;
    const session = data.session;
    if (!session) {
      root.append(h("p", { class: "auth-body" }, "You're not signed in."),
        h("button", { type: "button", class: "btn btn-primary auth-wide", "data-action": "sign-in" }, "Sign in or create account"));
      root.querySelector<HTMLButtonElement>('[data-action="sign-in"]')?.addEventListener("click", () => setMode("sign-in"));
      return;
    }
    const out = h("button", { type: "button", class: "btn btn-secondary auth-wide auth-danger" }, "Sign out");
    out.addEventListener("click", () => {
      out.disabled = true;
      // Local scope: this device only. The access token stays valid until it expires (auth-js signOut JSDoc).
      a.signOut({ scope: "local" })
        .then(() => { opts.onSignedOut?.(); render(true); })
        .catch(() => live.say(COPY.generic, "error"))
        .finally(() => { out.disabled = false; });
    });
    root.append(h("p", { class: "auth-body" }, COPY.signedInAs(session.user.email ?? "your account")), out,
      h("p", { class: "auth-hint" }, COPY.signOutNote));
  }

  render(false);
  return {
    setMode,
    destroy() { destroyed = true; el.replaceChildren(); },
  };
}

