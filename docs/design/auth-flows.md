# Sign-in flows: screens, states and copy

> Owner: `ux-designer-apple-hig` (Wren). Decision D7. Visual design (glass levels, tokens) is Sable's to add before the build. Calls behind each step: skill `supabase-auth-flows`; security rules: `docs/06-auth-and-roles.md`.

## Principles
* **One sheet, three modes.** "Sign in", "Create account" and "Reset password" are modes of one sheet, not separate pages (HIG sheets: Cancel top-left, primary action bottom, full keyboard support).
* **Google first, email second.** "Continue with Google" is the top button; below it a divider "or", then email and password.
* **Accessible authentication (WCAG 3.3.8).** No puzzles, paste allowed, password managers work: `autocomplete="email"`, `"current-password"` (sign in), `"new-password"` (create account, reset). Show/hide password toggle with the accessible name "Show password". Targets ≥ 44×44 px.
* **Never reveal whether an email has an account.** Same message for known and unknown emails on sign-up and reset.
* **Errors in words, next to the field,** announced via `aria-live="polite"`, with focus moved to the first field in error. No error codes on screen.
* **Where it appears:** on first launch after the age notice, and whenever a request returns 401. The Agents tab is shown only after the server confirms `super_admin`.

## Flows

### Create account
1. Sheet "Create account": Email, Password (rule shown before typing: "At least 8 characters"; PENDING the project's real minimum), button **Create account**, link "Already have an account? Sign in".
2. Success → "Check your email" screen: "We've sent a link to **{email}**. Open it on this phone to finish." Buttons **Open Mail** (iOS/Android mail app link when available) and "Use a different email".
3. Link opens `/auth/confirm` (possibly in Safari, not the installed app) → "Email confirmed. Go back to Pocket Bartender and sign in." with **Open Pocket Bartender**.

### Sign in
1. Sheet "Sign in": **Continue with Google**, divider "or", Email, Password, **Sign in**, links "Forgot password?" and "Create account".
2. Success → sheet closes; the screen the person was on reloads its data.
3. Google → system browser/Google screen → back to `/auth/callback` → "Signing you in…" (spinner with text, ≤ 10 s, then an error state).

### Forgot / reset password
1. "Forgot password?" → mode "Reset password": Email, **Send reset link**.
2. Always: "If an account exists for **{email}**, we've sent a reset link."
3. Link → `/auth/reset` → "Set a new password": New password (`new-password`), **Save password** → "Password changed. You're signed in." (or "Go back to Pocket Bartender and sign in" if opened outside the app).

### Sign out
Settings → Account → **Sign out** (destructive style, no confirmation needed; one tap is easy to undo by signing in). Signs out on this device only. Copy under it: "Signs you out on this phone. Your bar and favourites stay on this phone."

### Approve needs a fresh sign-in (super_admin only)
Approve returns `reauth_required` → sheet "Confirm it's you": "For your safety, sign in again to approve changes." Google button or password field (email prefilled, read-only). Success → Approve runs again automatically once and the result is announced.

## States and copy

| Situation | Copy | Notes |
|---|---|---|
| Wrong email or password | "That email and password don't match. Try again or reset your password." | `invalid_credentials`; focus to password |
| Email not confirmed | "Confirm your email first. We can send the link again." + **Resend link** | `email_not_confirmed` |
| Sign-up for an existing email | Same as success: "Check your email" | No enumeration |
| Weak password | "Use at least 8 characters." | Inline, as they type after first blur |
| Too many attempts | "Too many tries. Wait a minute, then try again." | Supabase rate limit |
| Offline | "You're offline. Sign in when you're back online. Saved recipes still work." | Sheet stays open |
| Google cancelled | (return to the sheet, no error) | Person chose to cancel |
| Google failed | "Couldn't sign in with Google. Try again, or use your email." | |
| Link expired or used | "This link has expired. Ask for a new one." + **Send a new link** | |
| Session expired (401 on any call) | "You've been signed out. Sign in to continue." | Then retry the original action once |
| Not allowed (403 on console) | "This area is only for the app owner." | Never explain roles further |
| Sign-in service down (503) | "Sign-in is unavailable right now. Try again in a few minutes." | |

## Acceptance criteria (for `qa-engineer`)
1. Every flow above works with VoiceOver and TalkBack; every field has a visible label; errors are announced.
2. Password managers fill sign-in and save on sign-up; paste works everywhere.
3. Sign-up and reset show identical copy for known and unknown emails.
4. 401 on any call opens Sign in and retries once after success; 403 never opens Sign in.
5. Approve with a sign-in older than 5 minutes shows "Confirm it's you" and succeeds after re-sign-in.
6. No screen shows an error code, token or raw Supabase message.
7. On a real iPhone with the installed PWA: confirm-email and reset links opened from Mail complete correctly (device test).
