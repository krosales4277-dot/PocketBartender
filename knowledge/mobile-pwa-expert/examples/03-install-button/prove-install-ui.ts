// Example 3 proof: drive install-ui.js in Chromium with a simulated beforeinstallprompt (Android path)
// and in an iPhone emulation (help text path). Run: node prove-install-ui.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, devices } from "@playwright/test";

const moduleSrc = readFileSync(new URL("./install-ui.js", import.meta.url), "utf8").replace("export function", "function");
const html = `<!doctype html><html lang="en"><body>
  <button id="install" type="button">Install Pocket Bartender</button>
  <p id="ios-help">To install: tap <strong>Share</strong>, then <strong>Add to Home Screen</strong>.</p>
  <script>${moduleSrc}
  setupInstallUI({ button: document.getElementById("install"), iosHelp: document.getElementById("ios-help") });</script>
</body></html>`;

const browser = await chromium.launch();
try {
  // Android-like: fire a fake beforeinstallprompt with prompt() and userChoice.
  const android = await browser.newPage({ ...devices["Pixel 7"] });
  await android.setContent(html);
  assert.equal(await android.isVisible("#install"), false, "hidden until the browser says it's installable");
  assert.equal(await android.isVisible("#ios-help"), false);
  await android.evaluate(() => {
    const e = new Event("beforeinstallprompt", { cancelable: true }) as any;
    e.prompt = () => { (window as any).prompted = ((window as any).prompted ?? 0) + 1; };
    e.userChoice = Promise.resolve({ outcome: "accepted", platform: "web" });
    window.dispatchEvent(e);
    (window as any).defaultPrevented = e.defaultPrevented;
  });
  assert.equal(await android.evaluate(() => (window as any).defaultPrevented), true, "preventDefault() called");
  assert.equal(await android.isVisible("#install"), true);
  await android.click("#install");
  await android.waitForFunction(() => document.getElementById("install")!.dataset.lastOutcome === "accepted");
  assert.equal(await android.evaluate(() => (window as any).prompted), 1, "prompt() called exactly once");
  assert.equal(await android.isVisible("#install"), false);

  // iPhone: no event exists, so the help text shows instead.
  const ios = await browser.newPage({ ...devices["iPhone 15"] });
  await ios.setContent(html);
  assert.equal(await ios.isVisible("#ios-help"), true);
  assert.equal(await ios.isVisible("#install"), false);
  console.log("PASS 03-install-button: Android prompt flow and iPhone help both behave");
} finally {
  await browser.close();
}
