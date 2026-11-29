import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

// Collect CSP violations and page errors: the strict CSP must not break the app.
function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error") problems.push(`console: ${m.text()}`); });
  return problems;
}

const seen = async (page: Page) => { await page.addInitScript(() => { window.localStorage.setItem("pb.ageNotice.v1", "seen"); }); };

test("home renders with the welcome card, five tabs and the Snap hero", async ({ page }) => {
  const problems = watch(page);
  const res = await page.goto("/");
  expect(res?.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page.getByRole("dialog", { name: "Welcome to Pocket Bartender" })).toBeVisible();
  await expect(page.getByText("For adults of legal drinking age where you live.")).toBeVisible();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Pocket Bartender" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Snap my bar" })).toBeVisible();
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const name of ["Home", "Snap", "My bar", "Favourites", "Settings"]) await expect(nav.getByRole("link", { name })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  expect(problems.filter((p) => !/Failed to load resource/.test(p))).toEqual([]);
});

test("the welcome card stays dismissed after Continue", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.reload();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("tabs navigate in-app and move focus to the page heading", async ({ page }) => {
  await seen(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Main" });
  for (const [tab, path, heading] of [["Snap", "/snap", "Snap"], ["My bar", "/bar", "My bar"], ["Favourites", "/favourites", "Favourites"], ["Settings", "/settings", "Settings"], ["Home", "/", "Pocket Bartender"]] as const) {
    await nav.getByRole("link", { name: tab }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeFocused();
    await expect(nav.getByRole("link", { name: tab })).toHaveAttribute("aria-current", "page");
  }
});

test("deep links work (SPA rewrites), unknown paths get a real 404", async ({ page, request }) => {
  for (const [path, heading] of [["/snap", "Snap"], ["/bar", "My bar"], ["/settings", "Settings"]] as const) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
  }
  expect((await request.get("/api/vision")).status()).toBe(404);
  expect((await request.get("/nope")).status()).toBe(404);
});

test("manifest, icons and sw.js are served with the right headers", async ({ request }) => {
  const m = await request.get("/manifest.webmanifest");
  expect(m.headers()["content-type"]).toBe("application/manifest+json");
  const manifest = await m.json() as { icons: { src: string }[] };
  for (const i of manifest.icons) expect((await request.get(i.src)).status()).toBe(200);
  expect((await request.get("/icons/apple-touch-icon-180.png")).status()).toBe(200);
  const sw = await request.get("/sw.js");
  expect(sw.headers()["cache-control"]).toBe("no-cache");
  const headers = (await request.get("/")).headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["permissions-policy"]).toContain("geolocation=()");
});

test("service worker registers, controls the page and serves the shell offline", async ({ page, context }) => {
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.goto("/bar");
  await expect(page.getByRole("heading", { level: 1, name: "My bar" })).toBeVisible();
  await expect(page.getByText("You're offline.")).toBeVisible();
  await context.setOffline(false);
});

test("Settings shows the install row and its help sheet", async ({ page }) => {
  await seen(page);
  await page.goto("/settings");
  await expect(page.getByRole("heading", { name: "Install the app" })).toBeVisible();
  await page.getByRole("button", { name: "Install app" }).click();
  await expect(page.getByRole("dialog", { name: "Install Pocket Bartender" })).toContainText(/Add to Home Screen|install option|Install/);
});

test("touch targets in the tab bar are at least 44x44", async ({ page }) => {
  await seen(page);
  await page.goto("/");
  for (const link of await page.getByRole("navigation", { name: "Main" }).getByRole("link").all()) {
    const box = await link.boundingBox();
    expect(box?.width).toBeGreaterThanOrEqual(44);
    expect(box?.height).toBeGreaterThanOrEqual(44);
  }
});

for (const path of ["/snap", "/bar", "/settings", "/nope"]) {
  for (const scheme of ["dark", "light"] as const) {
    test(`no serious or critical axe violations on ${path} (${scheme})`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }
}

test("first service worker install does not reload the page", async ({ page }) => {
  await seen(page);
  let navigations = 0;
  page.on("framenavigated", (f) => { if (f === page.mainFrame()) navigations++; });
  await page.goto("/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.waitForTimeout(300);
  expect(navigations).toBe(1);
});
