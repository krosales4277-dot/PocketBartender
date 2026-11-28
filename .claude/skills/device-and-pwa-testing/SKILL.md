---
name: device-and-pwa-testing
description: "Test Pocket Bartender on real phones: install, standalone mode, offline, camera, safe areas and screen readers on iPhone and Android. Use before releases and after changes to the manifest, service worker or install flow."
metadata:
  roster-id: S31
  owner: qa-engineer
---

# Device and PWA testing

Lighthouse 12 has no PWA category: check installability in Chrome DevTools ▸ Application ▸ Manifest (Installability section) and on devices.

## Matrix (minimum)
| Device | Browser | Checks |
|---|---|---|
| iPhone, current iOS | Safari | Add to Home Screen, icon, standalone, safe areas, camera, offline, VoiceOver |
| iPhone, iOS 16.4+ | Chrome | Add to Home Screen from Share menu |
| Pixel / Android | Chrome | Install button (`beforeinstallprompt`), WebAPK, offline, TalkBack |
| Samsung | Samsung Internet | Install, camera |
| Desktop | Chrome | Console with keyboard only |

## Scripted checks per release
1. Fresh visit → tap → wait 30 s → Install offered (Android).
2. Installed app opens standalone at `/?source=pwa`; no install help shown.
3. Snap a real bar photo → chips → results in < 10 s on 4G.
4. Airplane mode → app opens, favourites and cached recipes work, vision shows offline message.
5. New deploy → "Update available" appears; reload gets new version.
6. Outbound article link opens the publisher's site (D5).
Record results in `docs/qa/release-<date>.md`.
