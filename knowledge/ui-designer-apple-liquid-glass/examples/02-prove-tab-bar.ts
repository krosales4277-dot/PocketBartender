// Proves the tab bar follows the HIG + our tokens in a real browser: glass applied, labels on every tab,
// 44 px targets, opaque under Increase Contrast, no transitions under Reduce Motion, axe-clean.
// Run: node 02-prove-tab-bar.ts
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium, devices } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const url = pathToFileURL(new URL("./02-glass-tab-bar.html", import.meta.url).pathname).href;
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ ...devices["iPhone 15"] });   // axe needs an explicit context
  const page = await context.newPage();
  await page.goto(url);
  const bar = page.locator(".tabbar");
  assert.match(await bar.evaluate(e => getComputedStyle(e).backdropFilter), /blur\(24px\)/);
  assert.equal(await bar.evaluate(e => getComputedStyle(e).backgroundColor), "rgba(28, 28, 30, 0.8)");
  const tabs = page.getByRole("navigation", { name: "Main" }).getByRole("link");
  assert.deepEqual(await tabs.allInnerTexts(), ["Snap", "My Bar", "Favourites", "Settings"], "every tab has a text label");
  for (const t of await tabs.all()) { const b = (await t.boundingBox())!; assert.ok(b.width >= 44 && b.height >= 44, "44x44 target"); }
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  assert.deepEqual(results.violations.map(v => v.id), []);

  await page.emulateMedia({ contrast: "more", reducedMotion: "reduce" });
  assert.equal(await bar.evaluate(e => getComputedStyle(e).backgroundColor), "rgb(0, 0, 0)", "opaque under Increase Contrast");
  assert.equal(await bar.evaluate(e => getComputedStyle(e).backdropFilter), "none");
  assert.match(await tabs.first().evaluate(e => getComputedStyle(e).transitionDuration), /^0s/, "no transitions under Reduce Motion");
  console.log("PASS 02-glass-tab-bar: glass, labels, targets, axe, Increase Contrast and Reduce Motion fallbacks");
} finally { await browser.close(); }
