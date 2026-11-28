// Example 1: the core flow with the camera input and a mocked /api/vision.
// Docs: ../../docs/playwright-network-and-service-workers.md
import { test, expect } from "@playwright/test";

test("snap → chips → remove one", async ({ page }) => {
  await page.route("**/api/vision", (route) => route.fulfill({ json: { items: ["Gin", "Lime juice", "Tonic water"] } }));
  await page.goto("/");
  const vision = page.waitForResponse("**/api/vision");                    // no await before the action
  await page.setInputFiles("#photo", "fixtures/bar.jpg");
  const res = await vision;
  expect(res.request().postDataJSON()).toMatchObject({ mediaType: "image/jpeg" });

  await expect(page.getByRole("status")).toHaveText("3 ingredients found");
  await expect(page.getByRole("listitem")).toHaveCount(3);
  await page.getByRole("button", { name: "Remove Lime juice" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("status")).toHaveText("Lime juice removed");
});

test("vision failure offers manual entry, no crash", async ({ page }) => {
  await page.route("**/api/vision", (route) => route.fulfill({ status: 502, json: { error: { code: "upstream" } } }));
  await page.goto("/");
  await page.setInputFiles("#photo", "fixtures/bar.jpg");
  await expect(page.getByRole("status")).toHaveText(/type your ingredients instead/);
  await expect(page.getByRole("link", { name: "Type ingredients instead" })).toBeVisible();
});
