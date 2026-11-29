# Sign-in flows: screens, states and copy

> Owner: `ux-designer-apple-hig` (Wren). Decision D7 (narrowed by D8 #4). Visual design (glass levels, tokens) is Sable's. Calls behind each step: skill `supabase-auth-flows`; security rules: `docs/06-auth-and-roles.md`. Landing pages and their ACs: `docs/design/app-flows.md` section 9. Strings by key: `docs/design/copy.md`.

## Principles
* **One sheet, seven modes.** The sheet swaps its content between modes; sheets never stack (a mode change replaces the content, focus moves to the new mode's title). Cancel is top-left in every mode; the primary action is at the bottom (HIG sheets). The seven modes:
  1. **Sign in**
  2. **Create account**
  3. **Forgot password** (ask for the email)
  4. **Check your email** (after create account)
  5. **Reset link sent** (after forgot password)
  6. **Confirm your email** (title "Confirm your email"; body "Your email isn't confirmed yet. We can send the link again."; button **Resend link**)
  7. **Confirm it's you** (Approve re-sign-in, `super_admin` only; email read-only)
* **Google first, email second.** "Continue with Google" is the top button (Google's "G" mark, per D8); below it a divider "or", then email and password.
* **Accessible authentication (WCAG 3.3.8).** No puzzles, paste allowed, password managers work: `autocomplete="email"`, `"current-password"` (sign in), `"new-password"` (create account, reset, change). Show/hide password toggle with the accessible name "Show password" (`aria-pressed`). Targets at least 44x44 px.
* **Never reveal whether an email has an account.** Same message for known and unknown emails on sign-up and reset.
* **Errors in words, next to the field,** announced via `aria-live="polite"`, with focus moved to the first field in error. No error codes on screen.
* **Busy labels.** While a request runs the primary button is disabled and its label changes: "Signing in…", "Creating account…", "Sending…", "Saving…", "Confirming…" (keys `auth.busy.*`). Continue with Google reads "Opening Google…" while it starts (and is restored if the page returns from the back/forward cache); Settings > Sign out reads "Signing out…". The button keeps its width; the change is announced once.
* **Opening the sheet from other pages:** the Agents page and other non-shell code dispatch `pb:open-sign-in` (`OPEN_SIGN_IN_EVENT`, `src/shared/contracts/mount.ts`) with `detail { reason: "agents" | "reauth" | "expired", returnFocus, done(signedIn) }`; details in `app-flows.md` section 1.
* **Where it appears:** only when needed (Snap photo step, Settings > Account, any 401, Approve re-sign-in). Not on first launch (D8 #4: public screens need no account). Agents is reached from a Settings row that exists only after the server confirms `super_admin`; it is not a tab.

## Flows

### Create account
1. Mode "Create account": Email, Password (rule shown before typing: "At least 8 characters"; PENDING the project's real minimum), button **Create account**, link "Already have an account? Sign in".
2. Success: mode "Check your email": "We've sent a link to **{email}**. Open it on this device to finish." Buttons **Use a different email** and **Back to sign in**. No "Open Mail" button (we cannot reliably open a mail app from a web app).
3. Link opens `/auth/confirm` (possibly in the browser, not the installed app): "Email confirmed. Go back to Pocket Bartender and sign in." with **Open Pocket Bartender**.

### Sign in
1. Mode "Sign in": **Continue with Google**, divider "or", Email, Password, **Sign in**, links "Forgot password?" and "Create account".
2. Success: sheet closes; the screen the person was on reloads its data (and a pending Snap or 401 action is retried once).
3. Google: system browser/Google screen, back to `/auth/callback`, "Signing you in…" (spinner with text, at most 10 s, then an error state).

### Forgot / reset password
1. "Forgot password?" swaps to mode "Forgot password": Email, **Send reset link**.
2. Always mode "Reset link sent": "If an account exists for **{email}**, we've sent a reset link."
3. Link opens `/auth/reset`: "Set a new password": New password (`new-password`), **Save password**. If the new password equals the current one: "That's your current password. Choose a different one." (`auth.samePassword`). Success: "Password changed. You're signed in." (or "Go back to Pocket Bartender and sign in" if opened outside the app).

### Sign out
Settings > Account > **Sign out** (destructive style, no confirmation needed; one tap is easy to undo by signing in). Signs out on this device only. Copy under it: "Signs you out on this device. Your bar and favourites stay on this device."

### Approve needs a fresh sign-in (super_admin only)
Approve returns `reauth_required`: mode "Confirm it's you": "For your safety, sign in again to approve changes." Google button or password field (email prefilled, read-only). Success with a password: Approve runs again automatically once and the result is announced. **With Google** the sign-in is a full-page round trip, so the automatic retry is lost: the person returns to the same proposal, sees "You're signed in again. Tap Approve to continue." and may need a second Approve tap (accepted for v1).

## States and copy

| Situation | Copy | Notes |
|---|---|---|
| Wrong email or password | "That email and password don't match. Try again or reset your password." | `invalid_credentials`; focus to password |
| Email not confirmed | Inline error "Confirm your email first. We can send the link again." then mode 6 with title "Confirm your email", body "Your email isn't confirmed yet. We can send the link again." + **Resend link**; after resending: "If that email needs confirming, we've sent a new link." | `email_not_confirmed` |
| Confirm link opened in a different browser | "This link opened in a different browser from the one you signed up in. Go back to Pocket Bartender and sign in. If we still need to confirm your email, we can send a new link." + **Sign in**, **Go to Home** | We don't claim it is confirmed |
| Reset link opened in a different browser | "This link opened in a different browser from the one you asked from. Open it in that browser, or send a new link from this browser." + **Send a new link**, **Go to Home** | |
| Google starting | Button reads "Opening Google…", disabled | Restored if the page returns from the back/forward cache |
| Signing out | Row reads "Signing out…", disabled | Settings |
| Sign-up for an existing email | Same as success: "Check your email" | No enumeration |
| Weak password | "Use at least 8 characters." | Inline, as they type after first blur |
| Same password on reset | "That's your current password. Choose a different one." | `same_password` |
| Too many attempts | "Too many tries. Wait a minute, then try again." | Supabase rate limit |
| Offline | "You're offline. Sign in when you're back online. Saved recipes still work." | Sheet stays open, typed text kept |
| Google cancelled | (return to the sheet, no error) | Person chose to cancel |
| Google failed | "Couldn't sign in with Google. Try again, or use your email." | |
| Link expired or used | "This link has expired. Ask for a new one." + **Send a new link** | |
| Session expired (401 on any call) | "You've been signed out. Sign in to continue." | Then retry the original action once |
| Not allowed (403 on console) | "This area is only for the app owner." | Never explain roles further |
| Sign-in service down (503) | "Sign-in is unavailable right now. Try again in a few minutes." | |
| Sign-in not set up (production build without Supabase, D8) | "Sign-in isn't set up for this site yet." | No sign-in button; typing ingredients still works |

## Acceptance criteria (for `qa-engineer`; app-level ids AC-AUTH-* are in `app-flows.md`)
1. AC-SHEET-1: The sheet has exactly seven modes (list above); changing mode swaps content in the same dialog (one `dialog[open]` in the DOM at all times) and moves focus to the new title.
2. AC-SHEET-2: Cancel is the first focusable control, top-left, in every mode; Escape cancels; focus returns to the opener.
3. AC-SHEET-3: Every flow works with VoiceOver and TalkBack; every field has a visible label; errors are announced.
4. AC-SHEET-4: Password managers fill sign-in and save on sign-up; paste works everywhere.
5. AC-SHEET-5: Sign-up and reset show identical copy for known and unknown emails.
6. AC-SHEET-6: Busy labels: during a mocked slow request the primary button is disabled and reads "Signing in…", "Creating account…", "Sending…", "Saving…" or "Confirming…" for its mode; the label returns on error.
7. AC-SHEET-7: "Check your email" has no "Open Mail" button and the text contains "this device", not "this phone".
8. AC-SHEET-8: Reset with the current password shows exactly "That's your current password. Choose a different one."
9. AC-SHEET-9: 401 on any call opens Sign in and retries once after success; 403 never opens Sign in.
10. AC-SHEET-10: Approve with a sign-in older than 5 minutes shows "Confirm it's you" and succeeds after a password re-sign-in; after a Google re-sign-in the person returns to the proposal and may tap Approve again (AC-APR-9 in `app-flows.md`).
13. AC-SHEET-12: The sheet opens for `pb:open-sign-in` with each reason and reports `done` correctly (AC-NAV-7 in `app-flows.md`).
14. AC-SHEET-13: Mode 6 shows the title, body and **Resend link** above; Google shows "Opening Google…" and Sign out shows "Signing out…" while pending (AC-AUTH-16, AC-AUTH-17).
11. AC-SHEET-11: No screen shows an error code, token or raw Supabase message.
12. Device test: on a real iPhone with the installed PWA, confirm-email and reset links opened from Mail complete correctly.
