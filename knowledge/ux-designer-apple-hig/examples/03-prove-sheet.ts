// Proves the sheet pattern: modal, Cancel + Done, Escape dismisses without saving, focus moves into the
// sheet and back to the opener, status announced, axe-clean, 44 px targets. Run: node 03-prove-sheet.ts
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { chromium, devices } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ ...devices["iPhone 15"] });
  const page = await context.newPage();
  await page.goto(pathToFileURL(new URL("./03-add-ingredient-sheet.html", import.meta.url).pathname).href);
  const opener = page.getByRole("button", { name: "Add ingredient" });

  await opener.click();
  const sheet = page.getByRole("dialog", { name: "Add ingredient" });
  assert.ok(await sheet.isVisible());
  assert.equal(await page.evaluate(() => document.activeElement?.id), "name", "focus moves into the sheet");
  assert.deepEqual((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag22aa"]).analyze()).violations.map(v => v.id), []);
  for (const b of await sheet.getByRole("button").all()) { const r = (await b.boundingBox())!; assert.ok(r.height >= 44 && r.width >= 44); }

  await page.getByLabel("Ingredient name").fill("Bitters");
  await page.keyboard.press("Escape");                                  // dismiss = Cancel, nothing saved
  assert.equal(await sheet.isVisible(), false);
  assert.deepEqual(await page.getByRole("list", { name: "Ingredients" }).getByRole("listitem").allInnerTexts(), ["Gin"]);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "open", "focus returns to the opener");

  await opener.click();
  await page.getByRole("button", { name: "Done" }).click();             // empty → stays open, explains
  assert.ok(await sheet.isVisible());
  assert.equal(await page.getByRole("status").innerText(), "Type an ingredient name first.");
  await page.getByLabel("Ingredient name").fill("Simple syrup");
  await page.getByRole("button", { name: "Done" }).click();
  assert.deepEqual(await page.getByRole("list", { name: "Ingredients" }).getByRole("listitem").allInnerTexts(), ["Gin", "Simple syrup"]);
  assert.equal(await page.getByRole("status").innerText(), "Simple syrup added");
  console.log("PASS 03-add-ingredient-sheet: Cancel/Done/Escape, focus in and back, validation message, axe-clean, 44 px");
} finally { await browser.close(); }
