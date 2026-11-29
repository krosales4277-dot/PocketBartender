// Sign-in copy (keys from docs/design/copy.md and docs/design/auth-flows.md, owner Wren) and the mapping
// from Supabase errors to that copy. Pure: unit-tested in tests/unit/auth.test.ts.
// Rule: never show a raw Supabase message or error code; never reveal whether an email has an account.

export const MIN_PASSWORD_LENGTH = 8; // must match Supabase → Auth → Providers → Email → minimum length (runbook)

export const COPY = {
  signIn: "Sign in", // sheet title, submit label and the landing pages' Sign in action (one string, Wren L1)
  notConfigured: "Sign-in isn't set up yet. You can still use everything that doesn't need an account.",
  reasonGeneric: "Sign in to continue.",
  reasonPhoto: "Sign in to read photos.",
  reasonAgents: "Sign in to open the Agents page.",
  sessionExpired: "You've been signed out. Sign in to continue.",
  notAllowed: "This area is only for the app owner.",
  offline: "You're offline. Sign in when you're back online. Saved recipes still work.",
  weakPassword: `Use at least ${MIN_PASSWORD_LENGTH} characters.`,
  passwordRule: `At least ${MIN_PASSWORD_LENGTH} characters.`,
  emailMissing: "Enter your email address.",
  emailInvalid: "Enter an email address like name@example.com.",
  passwordMissing: "Enter your password.",
  invalidCredentials: "That email and password don't match. Try again or reset your password.",
  emailNotConfirmed: "Confirm your email first. We can send the link again.",
  tooManyTries: "Too many tries. Wait a minute, then try again.",
  unavailable: "Sign-in is unavailable right now. Try again in a few minutes.",
  generic: "Something went wrong. Try again.",
  googleFailed: "Couldn't sign in with Google. Try again, or use your email.",
  checkEmailTitle: "Check your email",
  checkEmail: (email: string) => `We've sent a link to ${email}. Open it on this device to finish.`,
  resetSent: (email: string) => `If an account exists for ${email}, we've sent a reset link.`,
  resent: "If that email needs confirming, we've sent a new link.",
  signedInAs: (email: string) => `Signed in as ${email}`,
  signOutNote: "Signs you out on this device. Your bar and favourites stay on this device.",
  callbackSigning: "Signing you in…",
  confirmWorking: "Confirming your email…",
  confirmDone: "Email confirmed. Go back to Pocket Bartender and sign in.",
  confirmOutside: "You can close this tab and go back to the app.",
  linkExpired: "This link has expired. Ask for a new one.",
  resetTitle: "Set a new password",
  resetDone: "Password changed. You're signed in.",
  samePassword: "That's your current password. Choose a different one.",
  // A PKCE link (?code=) opened in a different browser from the one that asked for it: the code verifier
  // lives in the first browser (auth-js AuthPKCECodeVerifierMissingError). Honest: we don't know here whether
  // the email is confirmed, so we don't claim it. Sign-in says "Confirm your email first" if it isn't.
  confirmOtherBrowser: "This link opened in a different browser from the one you signed up in. Go back to Pocket Bartender and sign in. If we still need to confirm your email, we can send a new link.",
  resetOtherBrowser: "This link opened in a different browser from the one you asked from. Open it in that browser, or send a new link from this browser.",
  confirmTitle: "Confirm your email",
  // The "Confirm your email" sheet's body line; emailNotConfirmed above stays the inline sign-in error.
  resendBody: "Your email isn't confirmed yet. We can send the link again.",
  resetSentTitle: "Reset link sent",
  reauthTitle: "Confirm it's you",
  reauthBody: "For your safety, sign in again to approve changes.",
  reauthFailed: "That didn't match. Try again.",
  showPassword: "Show password",
  // Landing-page actions (copy.md auth.landing.*) and busy labels (auth.busy.*).
  landingAgain: "Try again",
  landingHome: "Go to Home",
  openApp: "Open Pocket Bartender",
  sendNewLink: "Send a new link",
  googleOpening: "Opening Google…",
} as const;

/** Busy labels for the primary button while a request runs (copy.md auth.busy.*). */
export const BUSY = {
  signIn: "Signing in…",
  create: "Creating account…",
  send: "Sending…",
  save: "Saving…",
  confirm: "Confirming…",
} as const;

export type Reason = "generic" | "photo" | "agents" | "sessionExpired";
export const REASONS: Record<Reason, string> = {
  generic: COPY.reasonGeneric,
  photo: COPY.reasonPhoto,
  agents: COPY.reasonAgents,
  sessionExpired: COPY.sessionExpired,
};

/** Where a message belongs: next to the email field, the password field, or the whole form. */
export type ErrorTarget = "email" | "password" | "form";
export interface UiError {
  target: ErrorTarget; text: string; resend?: boolean;
  /** The link was opened in a browser that doesn't hold its PKCE verifier (pages pick confirm/reset wording). */
  otherBrowser?: boolean;
}

interface ErrorLike { code?: unknown; status?: unknown; name?: unknown }

/**
 * Map an auth-js error (or a thrown network error) to copy. `online` is navigator.onLine.
 * `context` decides the wording for wrong credentials (normal sign-in vs the Approve re-auth sheet).
 */
export function messageForError(err: unknown, online: boolean, context: "sign-in" | "reauth" | "other" = "other"): UiError {
  if (!online) return { target: "form", text: COPY.offline };
  const e = (typeof err === "object" && err !== null ? err : {}) as ErrorLike;
  const code = typeof e.code === "string" ? e.code : "";
  const status = typeof e.status === "number" ? e.status : -1; // -1 = unknown (not a network failure)
  switch (code) {
    case "invalid_credentials":
      return { target: "password", text: context === "reauth" ? COPY.reauthFailed : COPY.invalidCredentials };
    case "email_not_confirmed":
      return { target: "form", text: COPY.emailNotConfirmed, resend: true };
    case "weak_password":
      return { target: "password", text: COPY.weakPassword };
    case "same_password":
      return { target: "password", text: COPY.samePassword };
    case "email_address_invalid":
    case "validation_failed":
      return { target: "email", text: COPY.emailInvalid };
    case "otp_expired":
    case "flow_state_expired":
    case "flow_state_not_found": // code unknown, already used or expired: the same honest "ask for a new one"
      return { target: "form", text: COPY.linkExpired };
    case "pkce_code_verifier_not_found":
    case "bad_code_verifier":
      return { target: "form", text: COPY.confirmOtherBrowser, otherBrowser: true };
    case "over_request_rate_limit":
    case "over_email_send_rate_limit":
      return { target: "form", text: COPY.tooManyTries };
  }
  if (status === 429) return { target: "form", text: COPY.tooManyTries };
  if (e.name === "AuthRetryableFetchError" || status === 0 || status >= 500) return { target: "form", text: COPY.unavailable };
  return { target: "form", text: COPY.generic };
}

/** Client-side checks before calling Supabase. Returns the first problem, or null. */
export function validateEmail(email: string): UiError | null {
  const v = email.trim();
  if (!v) return { target: "email", text: COPY.emailMissing };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { target: "email", text: COPY.emailInvalid };
  return null;
}

export function validateNewPassword(password: string): UiError | null {
  return password.length >= MIN_PASSWORD_LENGTH ? null : { target: "password", text: COPY.weakPassword };
}
