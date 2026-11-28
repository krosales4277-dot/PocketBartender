---
name: privacy-by-design
description: "Privacy rules for Pocket Bartender: photos processed in memory and never stored, optional location for weather (asked at use, rounded, not logged), local-only user data, and the privacy notice. Use when handling photos, location or any user data."
metadata:
  roster-id: S27
  owner: security-expert
---

# Privacy by design

- **Photos:** resized on the phone, sent once to `/api/vision`, passed to Claude, then dropped. Never written to Blobs, logs or analytics. Say so in the privacy notice.
- **Location (optional weather):** ask only when the user turns weather on; one-shot, low accuracy; allow a typed city. Round to 2 decimals before it leaves the function boundary; never store or log it.
- **User data** (My bar, favourites, preferences) stays on the device (IndexedDB) with export/import and a "Clear my data" button. No accounts.
- **Logs:** no request bodies, IPs, cookies or coordinates. Errors log a code and a short message.
- **Third parties:** Anthropic (photos), TheCocktailDB (ingredient names), Open-Meteo (rounded coordinates). List them in the privacy notice. Outbound article links (D5) send users to other sites under their own policies.
- **Privacy notice:** short, plain words, reachable from Settings and the first-run screen. Wording is open with the lead.
- New data use of any kind → `security-expert` review and a line in the notice before shipping.
