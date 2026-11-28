// Example 3: prove the a11y check has teeth: inject two classic regressions and expect axe to flag them.
import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("axe flags an unlabeled icon button and low contrast", async ({ page }) => {
  await page.goto("/");
  await page.evaluate(() => {
    const b = document.createElement("button"); b.textContent = ""; b.innerHTML = "<span aria-hidden='true'>×</span>";
    const p = document.createElement("p"); p.textContent = "Mocktail of the day"; p.style.color = "#333"; // on #121212
    document.querySelector("main")!.append(b, p);
  });
  const ids = (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map((v) => v.id);
  expect(ids).toEqual(expect.arrayContaining(["button-name", "color-contrast"]));
});
