// Landing pages for links that come back from Google and from emails (docs/design/app-flows.md §9):
//   /auth/callback  Google sign-in returns here with a PKCE ?code=
//   /auth/confirm   sign-up confirmation email (?token_hash=…&type=email|signup, or a PKCE ?code=)
//   /auth/reset     password reset email (?token_hash=…&type=recovery, or a PKCE ?code=), then "Set a new password"
// mountAuthPage(el) follows the shared Mount contract (src/shared/contracts/mount.ts): it focuses the page's <h1>
// and returns an Unmount that aborts in-flight work and removes listeners. It reads the URL ONCE, then removes
// the query and fragment with history.replaceState, so no code, token_hash or token stays in the address bar or
// history (AC-AUTH-7). Email links often open in Safari rather than the installed app (iPhone Mail), so the
// token_hash + verifyOtp path (Supabase docs, "Password-based Auth", PKCE flow) works in any browser.
// Every end state has an action row (AC-AUTH-10) and moves focus to its message.
import "./auth.css";
import type { GoTrueClient as AuthClient } from "@supabase/auth-js";
import type { Unmount } from "../shared/contracts/mount";
import { h } from "../lib/dom";
import { getAuth } from "../lib/supabase";
import { BUSY, COPY, messageForError, validateNewPassword } from "./messages";
import { authPageFor, parseAuthLink, takeNext, type AuthPage, type ParsedLink } from "./links";
import { mountAuth, type AuthSheet } from "./sheet";
import { busyLock, button, field, liveRegion, showError, withTimeout, type Tone } from "./ui";

const TIMEOUT_MS = 10_000;

export interface MountAuthPageOptions {
  /** For tests only. */
  auth?: AuthClient | null;
  href?: string;
  /** Navigate after success (default: location.replace). */
  navigate?: (path: string) => void;
}

const TITLES: Record<AuthPage, string> = { callback: "Signing in", confirm: COPY.confirmTitle, reset: COPY.resetTitle };

/** Mount an /auth/* landing page. Any other path renders nothing and returns a no-op Unmount. */
export function mountAuthPage(el: HTMLElement, opts: MountAuthPageOptions = {}): Unmount {
  const href = opts.href ?? window.location.href;
  const page = authPageFor(new URL(href).pathname);
  if (!page) return () => {};
  const link = parseAuthLink(href, page);
  // Scrub the URL before any network call: codes and token hashes must not linger in history.
  if (!opts.href) window.history.replaceState(null, "", new URL(href).pathname);

  const auth = opts.auth === undefined ? getAuth() : opts.auth;
  const navigate = opts.navigate ?? ((p: string) => window.location.replace(p));
  const ctl = new AbortController();
  const { signal } = ctl;
  let sheet: AuthSheet | null = null;

  const title = h("h1", { tabindex: "-1", id: "auth-page-title" }, TITLES[page]);
  const live = liveRegion();
  const body = h("div", { class: "auth-page-body" });
  const card = h("section", { class: "card auth-page", "aria-labelledby": "auth-page-title" }, title, live.el, body);
  el.replaceChildren(card);
  const lock = busyLock(card);
  title.focus();

  const alive = () => !signal.aborted;
  const go = (path: string) => { if (alive()) navigate(path); };
  /** End state: message in the live region, then focus moves to it so it is read even if the h1 had focus. */
  const end = (text: string, tone: Tone, ...actions: HTMLElement[]) => {
    if (!alive()) return;
    live.say(text, tone);
    body.replaceChildren(...(actions.length ? [h("div", { class: "auth-actions" }, ...actions)] : []));
    live.el.focus();
  };
  const homeLink = (text: string = COPY.landingHome, primary = false) =>
    h("a", { href: "/", class: `btn ${primary ? "btn-primary" : "btn-secondary"} auth-wide` }, text);
  const action = (text: string, onClick: () => void, primary = true) => {
    const b = button(text, `btn ${primary ? "btn-primary" : "btn-secondary"} auth-wide`);
    b.addEventListener("click", onClick, { signal });
    return b;
  };
  const sheetIn = (mode: "sign-in" | "reset" | "resend") => {
    const holder = h("div", {});
    body.replaceChildren(holder, h("div", { class: "auth-actions" }, homeLink()));
    live.say(null);
    sheet?.destroy();
    sheet = mountAuth(holder, { mode, auth, onSignedIn: () => go(takeNext(window.sessionStorage)) });
    holder.querySelector<HTMLElement>(".auth-title")?.focus();
  };
  const expired = (resendMode: "reset" | "resend", text: string = COPY.linkExpired) =>
    end(text, "error", action(COPY.sendNewLink, () => sheetIn(resendMode)), homeLink());
  /** Network trouble: retry the same step (the link is still in memory) or leave. */
  const retryable = (text: string, retry: () => void) =>
    end(text, "error", action(COPY.landingAgain, retry), homeLink());

  if (!auth) { end(COPY.notConfigured, "info", homeLink(COPY.landingHome, true)); return unmount; }

  const run = () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) { retryable(COPY.offline, run); return; }
    switch (page) {
      case "callback": void callback(auth, link); break;
      case "confirm": void confirm(auth, link); break;
      case "reset": void reset(auth, link); break;
    }
  };
  run();
  return unmount;

  function unmount(): void {
    ctl.abort();
    sheet?.destroy();
    sheet = null;
  }

  function working(text: string): void {
    live.say(text);
    body.replaceChildren(h("div", { class: "auth-working" }, h("span", { class: "auth-spinner", "aria-hidden": "true" }), h("span", {}, text)));
  }

  async function callback(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "cancelled") { go(takeNext(window.sessionStorage)); return; } // no error: they chose to cancel
    working(COPY.callbackSigning);
    if (l.kind === "code") {
      try {
        const { data, error } = await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS, signal);
        if (!alive()) return;
        if (!error && data.session) { go(takeNext(window.sessionStorage)); return; }
      } catch { if (!alive()) return; }
    }
    // The code is single-use, so "Try again" starts a fresh sign-in rather than repeating the exchange.
    end(COPY.googleFailed, "error", action(COPY.landingAgain, () => sheetIn("sign-in")), homeLink());
  }

  async function confirm(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "error" || l.kind === "none" || l.kind === "cancelled") { expired("resend"); return; }
    working(COPY.confirmWorking);
    try {
      const { error } = l.kind === "token_hash"
        ? await withTimeout(a.verifyOtp({ token_hash: l.tokenHash, type: l.type }), TIMEOUT_MS, signal)
        : await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS, signal);
      if (!alive()) return;
      if (error) { linkError(error, "resend", () => { void confirm(a, l); }); return; }
    } catch (e) {
      if (!alive()) return;
      linkError(e, "resend", () => { void confirm(a, l); });
      return;
    }
    end(COPY.confirmDone, "ok", homeLink(COPY.openApp, true));
    body.append(h("p", { class: "auth-hint" }, COPY.confirmOutside));
  }

  async function reset(a: AuthClient, l: ParsedLink): Promise<void> {
    if (l.kind === "error" || l.kind === "none" || l.kind === "cancelled") { expired("reset"); return; }
    if (l.kind === "token_hash" && l.type !== "recovery") { expired("reset"); return; }
    working(BUSY.confirm);
    try {
      const { error } = l.kind === "token_hash"
        ? await withTimeout(a.verifyOtp({ token_hash: l.tokenHash, type: "recovery" }), TIMEOUT_MS, signal)
        : await withTimeout(a.exchangeCodeForSession(l.code, l.flowId ? { flowId: l.flowId } : undefined), TIMEOUT_MS, signal);
      if (!alive()) return;
      if (error) { linkError(error, "reset", () => { void reset(a, l); }); return; }
    } catch (e) {
      if (!alive()) return;
      linkError(e, "reset", () => { void reset(a, l); });
      return;
    }
    newPasswordForm(a);
  }

  /** Offline, outage, rate limit → Try again. A link opened in the wrong browser → say so. Else expired or used. */
  function linkError(err: unknown, resendMode: "reset" | "resend", retry: () => void): void {
    const ui = messageForError(err, typeof navigator === "undefined" ? true : navigator.onLine);
    if (ui.text === COPY.offline || ui.text === COPY.unavailable || ui.text === COPY.tooManyTries) { retryable(ui.text, retry); return; }
    if (ui.otherBrowser) {
      if (resendMode === "reset") expired("reset", COPY.resetOtherBrowser);
      else {
        end(COPY.confirmOtherBrowser, "info", action(COPY.signIn, () => sheetIn("sign-in")), homeLink());
        // Email links usually open outside the installed app (iPhone Mail → Safari): say this tab can go.
        if (alive()) body.append(h("p", { class: "auth-hint" }, COPY.confirmOutside));
      }
      return;
    }
    expired(resendMode); // invalid, used or expired: the same honest message
  }

  function newPasswordForm(a: AuthClient): void {
    live.say(null);
    const passF = field({ label: "New password", type: "password", autocomplete: "new-password", hint: COPY.passwordRule });
    const submit = button("Save password", "btn btn-primary auth-wide", "submit");
    const form = h("form", { class: "auth-form", novalidate: true }, passF.wrap, submit);
    // A read-only email (username) field helps password managers save the new password against the account.
    void a.getSession().then(({ data }) => {
      const mail = data.session?.user.email;
      if (mail && alive()) form.prepend(field({ label: "Email", type: "email", autocomplete: "username", value: mail, readOnly: true }).wrap);
    });
    form.addEventListener("submit", (ev) => {
      ev.preventDefault();
      passF.setError(null); live.say(null);
      const bad = validateNewPassword(passF.input.value);
      if (bad) { showError(bad, { password: passF }, live); return; }
      if (!navigator.onLine) { live.say(COPY.offline, "error"); return; }
      const unlock = lock.lock(submit, BUSY.save, form);
      withTimeout(a.updateUser({ password: passF.input.value }), TIMEOUT_MS, signal)
        .then(({ error }) => {
          if (!alive()) return;
          unlock();
          if (error) { showError(messageForError(error, navigator.onLine), { password: passF }, live); return; }
          passF.input.value = "";
          end(COPY.resetDone, "ok", homeLink(COPY.landingHome, true));
        })
        .catch((e: unknown) => {
          if (!alive()) return;
          unlock();
          showError(messageForError(e, navigator.onLine), {}, live);
        });
    }, { signal });
    body.replaceChildren(form);
    passF.input.focus();
  }
}
