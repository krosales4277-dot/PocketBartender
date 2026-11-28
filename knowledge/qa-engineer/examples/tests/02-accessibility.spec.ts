// Example 2: axe scan with WCAG 2.0/2.1/2.2 A+AA tags, plus a 44 px target-size check axe doesn't do.
// Docs: ../../docs/playwright-accessibility-axe.md
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("home and results have no detectable WCAG A/AA violations", async ({ page }) => {
  await page.route("**/api/vision", (route) => route.fulfill({ json: { items: ["Gin", "Lime juice"] } }));
  await page.goto("/");
  await page.setInputFiles("#photo", "fixtures/bar.jpg");
  await expect(page.getByRole("listitem")).toHaveCount(2);

  const results = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);

  for (const target of await page.locator("button, .btn").all()) {
    const box = (await target.boundingBox())!;
    expect(Math.min(box.width, box.height), await target.innerText()).toBeGreaterThanOrEqual(44);
  }
});
