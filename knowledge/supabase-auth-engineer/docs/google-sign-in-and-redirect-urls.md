# Continue with Google, redirect URLs and email links

Status: **PENDING VERIFICATION**. `supabase.com` and `developers.google.com` were blocked on 2026-11-28 (see `00-sources-and-verification-status.md`). Only the lines marked (source: package) were read; everything else is the team's design and must be checked against the listed pages before the build.

## What we know (source: package, auth-js 2.119.2)
* `signInWithOAuth({ provider: 'google', options: { redirectTo } })` redirects to the provider and back; `redirectTo` defaults to `SITE_URL`; PKCE is supported.
* signUp and resetPasswordForEmail JSDoc point to "redirect URLs and wildcards" (`/docs/guides/auth/redirect-urls#use-wildcards-in-redirect-urls`) for adding extra redirect URLs.

## Configuration to verify and apply (PENDING VERIFICATION)
| Where | Setting | Value (placeholders only) |
|---|---|---|
| Google Cloud console → OAuth client (Web application) | Authorized redirect URI | `https://<project-ref>.supabase.co/auth/v1/callback` (Google returns to Supabase, never to Netlify directly) |
| Google Cloud console → OAuth consent screen | Scopes | `openid`, `email`, `profile` only. App name, support email, privacy policy link |
| Supabase → Auth → Providers → Google | Client ID / client secret | Entered **in the Supabase dashboard only**. The Google client secret never goes in Netlify, the repo or the browser |
| Supabase → Auth → URL configuration | Site URL | `https://<site>.netlify.app` (production) |
| Supabase → Auth → URL configuration | Redirect URLs (allow-list) | `https://<site>.netlify.app/auth/callback`, `/auth/confirm`, `/auth/reset`, plus Deploy Previews `https://deploy-preview-*--<site>.netlify.app/auth/callback` (wildcard syntax to verify), plus `http://localhost:8888/auth/callback` for `netlify dev` |

Security notes (inference):
* Use exact paths, not `/**`. A Deploy Preview wildcard lets any preview build receive auth codes. PKCE makes a stolen code useless without the verifier, but preview builds can run unreviewed code. So: no Deploy Previews for fork PRs (Netlify setting, `netlify-engineer`), and ideally a **separate Supabase project for previews** (lead decision).
* Don't request Google scopes beyond sign-in; we don't use provider tokens.

## Email confirmation and password reset (PENDING VERIFICATION)
* `emailRedirectTo: <origin>/auth/confirm` on sign-up; `redirectTo: <origin>/auth/reset` on reset; both must be in the allow-list.
* iPhone: links from Mail open in Safari, which doesn't share storage with the installed PWA, so a PKCE verifier saved in the PWA is missing. Plan: email templates that link to `<origin>/auth/confirm?token_hash=…&type=…`, and the page calls `verifyOtp({ token_hash, type })`. For recovery, the page then shows "Set a new password" (`updateUser`). After that, the person returns to the PWA and signs in.
