// The header sign-in spot (every screen except /auth/*), built with a fake Supabase project and mocked.
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { FAKE_KEY, FAKE_SUPABASE_URL, startSite, type Site } from "./support/site";
import { fakeSession, mockDrinks, mockImages, seenWelcome, signIn } from "./support/mocks";

const EMAIL = "sam@example.test";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" };
const SCREENS = ["/", "/snap", "/bar", "/favourites", "/settings"];
const WIDTHS = [320, 390];

async function noSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
}

/** Password sign-in answers with a session; everything else is a quiet 200 or 404. */
async function mockSignInApi(page: Page): Promise<void> {
  await page.route(`${FAKE_SUPABASE_URL}/auth/v1/**`, (route) => {
    const req = route.request();
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const url = req.url();
    const session = fakeSession(EMAIL);
    if (url.includes("/token")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(session) });
    if (url.includes("/user")) return route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(session.user) });
    return route.fulfill({ status: 404, headers: { ...CORS, "content-type": "application/json" }, body: "{}" });
  });
}

test.describe("header sign-in (configured)", () => {
  let site: Site;
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    site = await startSite({ VITE_SUPABASE_URL: FAKE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_KEY });
  });
  test.afterAll(async () => { await site.stop(); });
  test.beforeEach(async ({ page }) => {
    await seenWelcome(page);
    await mockDrinks(page);
    await mockImages(page);
  });

  for (const width of WIDTHS) {
    test(`Sign in is visible, 44 px tall, beside Help on every screen at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 720 });
      await mockSignInApi(page);
      for (const path of SCREENS) {
        await page.goto(`${site.url}${path}`);
        const header = page.getByRole("banner");
        const pill = header.getByRole("button", { name: "Sign in", exact: true });
        await expect(pill).toBeVisible();
        const help = header.getByRole("link", { name: "How it works" });
        await expect(help).toBeVisible();
        const box = await pill.boundingBox();
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        const helpBox = await help.boundingBox();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual((helpBox?.x ?? 0) + 1);
        expect((helpBox?.x ?? 0) + (helpBox?.width ?? 0)).toBeLessThanOrEqual(width);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      }
    });
  }

  test("the pill opens the sign-in dialog with Continue with Google, then becomes the account button", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 780 });
    await mockSignInApi(page);
    await page.goto(`${site.url}/bar`);
    const pill = page.getByRole("banner").getByRole("button", { name: "Sign in", exact: true });
    await pill.click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Continue with Google/ })).toBeVisible();
    await noSeriousAxe(page);
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill("correct horse battery");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await expect(page.locator("dialog")).toHaveCount(0);
    const account = page.getByRole("banner").getByRole("link", { name: `Account, signed in as ${EMAIL}` });
    await expect(account).toBeVisible();
    await expect(account).toHaveText("S");
    await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toHaveCount(0);
    await noSeriousAxe(page);
    await account.click();
    await expect(page).toHaveURL(`${site.url}/settings#account`);
    await expect(page.getByRole("region", { name: "Account", exact: true })).toContainText(EMAIL);
  });

  test("Cancel returns focus to the pill", async ({ page }) => {
    await mockSignInApi(page);
    await page.goto(`${site.url}/`);
    const pill = page.getByRole("banner").getByRole("button", { name: "Sign in", exact: true });
    await pill.click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(pill).toBeFocused();
  });

  test("a stored session shows the account button on every screen and axe is clean", async ({ page }) => {
    await signIn(page);
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 720 });
      for (const path of SCREENS) {
        await page.goto(`${site.url}${path}`);
        const account = page.getByRole("banner").getByRole("link", { name: `Account, signed in as ${EMAIL}` });
        await expect(account).toBeVisible();
        const box = await account.boundingBox();
        expect(box?.width ?? 0).toBeGreaterThanOrEqual(44);
        expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
        await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toHaveCount(0);
      }
      await noSeriousAxe(page);
    }
  });

  test("Home offers Sign in or create an account while signed out, and not once signed in", async ({ page }) => {
    await mockSignInApi(page);
    await page.goto(`${site.url}/`);
    const link = page.getByRole("main").getByRole("button", { name: "Sign in or create an account" });
    await expect(link).toBeVisible();
    await link.click();
    await expect(page.getByRole("dialog", { name: "Sign in" })).toBeVisible();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(link).toBeFocused();
    await noSeriousAxe(page);
  });

  test("Home hides that link when signed in", async ({ page }) => {
    await signIn(page);
    await page.goto(`${site.url}/`);
    await expect(page.getByRole("banner").getByRole("link", { name: /^Account, signed in as/ })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sign in or create an account" })).toHaveCount(0);
  });

  test("the header button is not shown on /auth/callback", async ({ page }) => {
    await mockSignInApi(page);
    await page.goto(`${site.url}/auth/callback`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(page.getByRole("banner").getByRole("button", { name: "Sign in" })).toBeHidden();
    await expect(page.getByRole("banner").getByRole("link", { name: /^Account/ })).toBeHidden();
    await expect(page.getByRole("banner").getByRole("link", { name: "How it works" })).toBeVisible();
  });
});

test.describe("header sign-in (no Supabase config at build)", () => {
  let site: Site;
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    site = await startSite({});
  });
  test.afterAll(async () => { await site.stop(); });
  test.beforeEach(async ({ page }) => { await seenWelcome(page); await mockDrinks(page); await mockImages(page); });

  test("the pill still shows and opens the 'isn't set up yet' sheet; Home has no sign-in link", async ({ page }) => {
    await page.goto(`${site.url}/`);
    await expect(page.getByRole("button", { name: "Sign in or create an account" })).toHaveCount(0);
    await page.getByRole("banner").getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog).toContainText("Sign-in isn't set up yet");
    await noSeriousAxe(page);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
  });
});

