// Landing pages for links that come back from Google and from emails (docs/design/app-flows.md §9):
//   /auth/callback  Google sign-in returns here with a PKCE ?code=
//   /auth/confirm   sign-up confirmation email (?token_hash=…&type=signup, or a PKCE ?code=)
//   /auth/reset     password reset email (?token_hash=…&type=recovery, or a PKCE ?code=), then "Set a new password"
// mountAuthPage(el) reads the URL ONCE, then removes the query and fragment with history.replaceState, so no
// code, token_hash or token stays in the address bar or history (AC-AUTH-7). Email links often open in
// Safari rather than the installed app (iPhone Mail), so the token_hash + verifyOtp path works in any browser.
import "./auth.css";
import type { GoTrueClient as AuthClient } from "@supabase/auth-js";
import { h } from "../lib/dom";
import { getAuth } from "../lib/supabase";
import { COPY, messageForError, validateNewPassword } from "./messages";
import { authPageFor, parseAuthLink, takeNext, type ParsedLink } from "./links";
import { mountAuth } from "./sheet";
import { field, liveRegion, setBusy, showError, withTimeout } from "./ui";

const TIMEOUT_MS = 10_000;

export interface MountAuthPageOptions {
  /** For tests only. */
  auth?: AuthClient | null;
  href?: string;
  /** Navigate after success (default: location.replace). */
  navigate?: (path: string) => void;
}

/** Returns false when the path isn't one of the /auth/* landing pages. */
export function mountAuthPage(el: HTMLElement, opts: MountAuthPageOptions = {}): boolean {
  const href = opts.href ?? window.location.href;
  const page = authPageFor(new URL(href).pathname);
  if (!page) return false;
  const link = parseAuthLink(href, page);
  // Scrub the URL before any network call: codes and token hashes must not linger in history.
  if (!opts.href) window.history.replaceState(null, "", new URL(href).pathname);

  const auth = opts.auth === undefined ? getAuth() : opts.auth;
  const navigate = opts.navigate ?? ((p: string) => window.location.replace(p));
  const title = h("h1", { tabindex: "-1" }, page === "reset" ? COPY.resetTitle : page === "confirm" ? "Confirm your email" : "Signing in");
  const live = liveRegion();
  const body = h("div", { class: "auth-page-body" });
  const card = h("section", { class: "card auth-page", "aria-labelledby": "auth-page-title" }, title, live.el, body);
  title.id = "auth-page-title";
  el.replaceChildren(card);

  if (!auth) { live.say(COPY.notConfigured); return true; }
  if (typeof navigator !== "undefined" && !navigator.onLine) { live.say(COPY.offline, "error"); return true; }

  const homeLink = (text: string) => h("a", { href: "/", class: "btn btn-primary auth-wide" }, text);
  const sheetIn = (mode: "sign-in" | "reset" | "resend") => {
    const holder = h("div", {});
    body.replaceChildren(holder);
    mountAuth(holder, { mode, auth, onSignedIn: () => navigate(takeNext(window.sessionStorage)) });
    holder.querySelector<HTMLElement>(".auth-title")?.focus();
  };
  const expired = (resendMode: "reset" | "resend") => {
    live.say(COPY.linkExpired, "error");
    const again = h("button", { type: "button", class: "btn btn-primary auth-wide" }, "Send a new link");
    again.addEventListener("click", () => sheetIn(resendMode));
    body.replaceChildren(again);
  };

  switch (page) {
    case "callback": void callback(auth, link); break;
    case "confirm": void confirm(auth, link); break;
    case "reset": void reset(auth, link); break;
  }
  return true;

  async function callback(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "cancelled") { navigate(takeNext(window.sessionStorage)); return; } // no error: they chose to cancel
    live.say(COPY.callbackSigning);
    body.replaceChildren(h("div", { class: "auth-spinner", "aria-hidden": "true" }));
    if (l.kind === "code") {
      try {
        const { data, error } = await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS);
        if (!error && data.session) { navigate(takeNext(window.sessionStorage)); return; }
      } catch { /* fall through to the failed state */ }
    }
    live.say(COPY.googleFailed, "error");
    const back = h("button", { type: "button", class: "btn btn-primary auth-wide" }, "Back to sign in");
    back.addEventListener("click", () => sheetIn("sign-in"));
    body.replaceChildren(back);
  }

  async function confirm(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "error" || l.kind === "none" || l.kind === "cancelled") { expired("resend"); return; }
    live.say(COPY.confirmWorking);
    try {
      if (l.kind === "token_hash") {
        const { error } = await withTimeout(a.verifyOtp({ token_hash: l.tokenHash, type: l.type }), TIMEOUT_MS);
        if (error) { handleLinkError(error, "resend"); return; }
      } else {
        const { error } = await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS);
        // A PKCE code opened in another browser (Mail → Safari) can't be exchanged here: the verifier lives in
        // the browser that signed up. Supabase has already checked the email link before redirecting with a
        // code (inference, PENDING VERIFICATION), so we say "confirmed, now sign in"; if it wasn't, sign-in
        // will say "Confirm your email first" and offer a new link.
        if (error && !["bad_code_verifier", "flow_state_not_found"].includes(error.code ?? "")) { handleLinkError(error, "resend"); return; }
      }
    } catch (e) { handleLinkError(e, "resend"); return; }
    live.say(COPY.confirmDone);
    body.replaceChildren(homeLink("Open Pocket Bartender"), h("p", { class: "auth-hint" }, COPY.confirmOutside));
  }

  async function reset(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "error" || l.kind === "none" || l.kind === "cancelled") { expired("reset"); return; }
    if (l.kind === "token_hash" && l.type !== "recovery") { expired("reset"); return; }
    try {
      const { error } = l.kind === "token_hash"
        ? await withTimeout(a.verifyOtp({ token_hash: l.tokenHash, type: "recovery" }), TIMEOUT_MS)
        : await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS);
      if (error) { handleLinkError(error, "reset"); return; }
    } catch (e) { handleLinkError(e, "reset"); return; }
    newPasswordForm(a);
  }

  function handleLinkError(err: unknown, resendMode: "reset" | "resend"): void {
    const ui = messageForError(err, typeof navigator === "undefined" ? true : navigator.onLine);
    if (ui.text === COPY.offline || ui.text === COPY.unavailable || ui.text === COPY.tooManyTries) { live.say(ui.text, "error"); return; }
    expired(resendMode); // invalid, used or expired: the same honest message
  }

  function newPasswordForm(a: AuthClient): void {
    live.say(null);
    const passF = field({ label: "New password", type: "password", autocomplete: "new-password", hint: COPY.passwordRule });
    const submit = h("button", { type: "submit", class: "btn btn-primary auth-wide" }, "Save password");
    const form = h("form", { class: "auth-form", novalidate: true }, passF.wrap, submit);
    // A read-only email (username) field helps password managers save the new password against the account.
    void a.getSession().then(({ data }) => {
      const mail = data.session?.user.email;
      if (mail) form.prepend(field({ label: "Email", type: "email", autocomplete: "username", value: mail, readOnly: true }).wrap);
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      passF.setError(null); live.say(null);
      const bad = validateNewPassword(passF.input.value);
      if (bad) { showError(bad, { password: passF }, live); return; }
      setBusy(form, true);
      a.updateUser({ password: passF.input.value })
        .then(({ error }) => {
          if (error) { showError(messageForError(error, navigator.onLine), { password: passF }, live); return; }
          passF.input.value = "";
          live.say(COPY.resetDone);
          body.replaceChildren(homeLink("Go to Home"));
        })
        .catch((e: unknown) => showError(messageForError(e, navigator.onLine), {}, live))
        .finally(() => setBusy(form, false));
    });
    body.replaceChildren(form);
    passF.input.focus();
  }
}

