// Install UI. Android/Chromium: keep beforeinstallprompt and show our own button.
// iPhone/iPad: there is no prompt, so show "Share, then Add to Home Screen" help. Pattern: knowledge/mobile-pwa-expert/examples/03-install-button.
import { installHelpFor, type InstallHelp } from "./lib/platform";

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let installed = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

export function initInstallEvents(): void {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // no mini-infobar; we show our own button in Settings
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferred = null;
    notify();
  });
}

export function installState(): { help: InstallHelp; canPrompt: boolean } {
  const standalone = window.matchMedia("(display-mode: standalone)").matches;
  const help = installed ? "installed" : installHelpFor(standalone, navigator as Navigator & { standalone?: boolean });
  return { help, canPrompt: deferred !== null && help !== "installed" };
}

export async function promptInstall(): Promise<void> {
  const ev = deferred;
  if (!ev) return;
  deferred = null; // prompt() works once per event
  notify();
  await ev.prompt();
  await ev.userChoice;
}

export function onInstallChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
