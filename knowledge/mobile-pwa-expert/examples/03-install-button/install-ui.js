// Install UI for Android (beforeinstallprompt) and iPhone (Share ▸ Add to Home Screen help).
// Pattern from web.dev "How to provide your own in-app install experience".
export function setupInstallUI({ button, iosHelp, win = window, nav = navigator }) {
  let deferredPrompt = null;
  const isStandalone = () => win.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);

  button.hidden = true;
  iosHelp.hidden = !(isIOS && !isStandalone());           // iOS has no prompt event: show instructions

  win.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();                                   // no mini-infobar; we show our own button
    deferredPrompt = e;
    if (!isStandalone()) button.hidden = false;
  });

  button.addEventListener("click", async () => {
    if (!deferredPrompt) return;
    button.hidden = true;
    deferredPrompt.prompt();                              // only once per event
    const { outcome } = await deferredPrompt.userChoice;  // "accepted" | "dismissed"
    deferredPrompt = null;
    button.dataset.lastOutcome = outcome;
  });

  win.addEventListener("appinstalled", () => { button.hidden = true; iosHelp.hidden = true; deferredPrompt = null; });
}
