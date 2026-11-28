// Registers /sw.js and shows "Update available" when a new version is waiting (skill: pwa).
export function registerServiceWorker(toast: HTMLElement): void {
  if (!("serviceWorker" in navigator) || import.meta.env.DEV) return;

  const message = toast.querySelector("p");
  const button = toast.querySelector("button");
  let userAskedToUpdate = false;
  let reloading = false;

  const showUpdate = (worker: ServiceWorker) => {
    if (!message || !button) return;
    message.textContent = "Update available.";
    button.textContent = "Reload";
    button.hidden = false;
    toast.hidden = false;
    button.onclick = () => {
      userAskedToUpdate = true;
      worker.postMessage({ type: "SKIP_WAITING" });
    };
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // Only reload when the user tapped Reload. The first install also fires controllerchange
    // (clients.claim), and reloading then would interrupt whatever the user is doing.
    if (reloading || !userAskedToUpdate) return;
    reloading = true;
    window.location.reload();
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).then((reg) => {
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener("updatefound", () => {
        const next = reg.installing;
        next?.addEventListener("statechange", () => {
          // Only an *update* (a page already controlled) needs the toast; the first install is silent.
          if (next.state === "installed" && navigator.serviceWorker.controller) showUpdate(next);
        });
      });
    }).catch(() => { /* no SW: the app still works online */ });
  });
}
