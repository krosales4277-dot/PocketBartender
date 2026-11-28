# Custom install button (`beforeinstallprompt`)

Source: web.dev, How to provide your own in-app install experience — https://web.dev/articles/customize-install (read 2026-11-28). MDN notes the event is not supported on iOS.

Pattern quoted from web.dev:
```js
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  // Prevent the mini-infobar from appearing on mobile
  e.preventDefault();
  // Stash the event so it can be triggered later.
  deferredPrompt = e;
  // Update UI notify the user they can install the PWA
  showInstallPromotion();
});
buttonInstall.addEventListener('click', async () => {
  hideInstallPromotion();
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;   // 'accepted' | 'dismissed'
  deferredPrompt = null;                                  // can't be used again
});
window.addEventListener('appinstalled', () => { hideInstallPromotion(); deferredPrompt = null; });
```
Key rules from the article:
* "You can only call prompt() on the deferred event once. If the user dismisses it, you'll need to wait until the beforeinstallprompt event fires again."
* Listen for `appinstalled`: it "fires whenever your PWA is installed, no matter what mechanism is used".
* Display mode detection (web.dev): `document.referrer.startsWith('android-app://')` → TWA; `matchMedia('(display-mode: standalone)').matches || navigator.standalone` → installed.
* iOS: no event; show "Share ▸ Add to Home Screen" help instead, and hide it in standalone mode.
