---
name: privacy-by-design
description: "Privacy rules for Pocket Bartender: photos processed in memory and never stored, no location, accounts in Supabase (D7), local-only bar data, and the privacy notice. Use when handling photos or any user data."
metadata:
  roster-id: S27
  owner: security-expert
---

# Privacy by design

- **Photos:** resized on the phone, sent once to `/api/vision`, passed to Claude, then dropped. Never written to Blobs, logs or analytics. Say so in the privacy notice.
- **Location:** not used. Weather is out of scope (D6), so the app never asks for location and `Permissions-Policy` keeps `geolocation=()`.
- **User data** (My bar, favourites, preferences) stays on the device (IndexedDB) with export/import and a "Clear my data" button.
- **Accounts (D7):** Supabase stores the email (or Google identity) and the `profiles` row (role). Nothing else about the person is sent to Supabase. Account deletion path: open question for the lead.
- **Logs:** no request bodies, IPs, cookies, access tokens or email addresses. Errors log a code and a short message.
- **Third parties:** Anthropic (photos), TheCocktailDB (ingredient names), Supabase (account email, role), Google (only if you choose Continue with Google). List them in the privacy notice. Outbound article links (D5) send users to other sites under their own policies.
- **Privacy notice:** short, plain words, reachable from Settings and the first-run screen. Wording is open with the lead.
- New data use of any kind → `security-expert` review and a line in the notice before shipping.
