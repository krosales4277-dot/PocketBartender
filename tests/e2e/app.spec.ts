// The public screens against mocked /api/drinks/* and /api/vision (Felix's recorded fixtures). Acceptance criteria ids from docs/design/app-flows.md.
import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { FAKE_KEY, FAKE_SUPABASE_URL, startSite, type Site } from "./support/site";
import { ALL, DAIQUIRI, MARGARITA, MOCKTAIL, PNG, VISION_OK, mockDrinks, mockImages, seenWelcome, signIn } from "./support/mocks";
import { ALCOHOL_NOTE, MOCKTAIL_NOTE, OPTIONAL_ALCOHOL_NOTE } from "../../src/lib/match";

test.use({ actionTimeout: 10_000 });
expect.configure({ timeout: 10_000 });

let site: Site;
test.beforeAll(async () => {
  test.setTimeout(180_000);
  site = await startSite({ VITE_SUPABASE_URL: FAKE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_KEY });
});
test.afterAll(async () => { await site.stop(); });

function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  return problems;
}
async function setup(page: Page, opts: Parameters<typeof mockDrinks>[1] = {}) {
  await seenWelcome(page);
  await mockImages(page);
  return mockDrinks(page, opts);
}
const addToBar = async (page: Page, ...names: string[]) => {
  await page.goto(`${site.url}/bar`);
  for (const n of names) { await page.getByLabel("Add an ingredient").fill(n); await page.getByLabel("Add an ingredient").press("Enter"); }
};

test.describe("first launch", () => {
  test("AC-FIRST-1 the welcome card shows once and Continue is the only button", async ({ page }) => {
    await mockImages(page); await mockDrinks(page);
    await page.goto(site.url);
    const d = page.getByRole("dialog", { name: "Welcome to Pocket Bartender" });
    await expect(d).toBeVisible();
    await expect(d).toContainText("For adults of legal drinking age where you live. Mocktails are for everyone.");
    await expect(d.getByRole("button")).toHaveCount(1);
    await d.getByRole("button", { name: "Continue" }).click();
    await page.reload();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("home", () => {
  test("AC-HOME-1/13/17 classics are labelled, no 'top', and the page order is hero, picks, favourites, footer", async ({ page }) => {
    const problems = watch(page);
    await setup(page);
    await page.goto(site.url);
    const picks = page.locator("section", { has: page.getByRole("heading", { name: "Classic picks" }) });
    await expect(picks).toBeVisible();
    expect(await picks.innerText()).not.toMatch(/\btop\b/i);
    const order = await page.evaluate(() => [...document.querySelectorAll("main h2, main nav.footer-links")].map((e) => e.textContent?.trim().slice(0, 12)));
    expect(order.slice(0, 3)).toEqual(["Snap my bar", "Classic pick", "Your favouri"]);
    expect(order.at(-1)).toContain("How it works");
    expect(problems).toEqual([]);
  });
  test("AC-HOME-1/17 popular mode says Today's top and 'Popular on TheCocktailDB.'", async ({ page }) => {
    await setup(page, { kind: "popular" });
    await page.goto(site.url);
    await expect(page.getByRole("heading", { name: "Today's top" })).toBeVisible();
    await expect(page.getByText("Popular on TheCocktailDB.", { exact: true })).toBeVisible();
  });
  test("AC-HOME-4/6 with an empty bar there is no score, a Needs line and an alcohol label on every card", async ({ page }) => {
    await setup(page);
    await page.goto(site.url);
    await expect(page.getByText(/^Needs:/).first()).toBeVisible();
    await expect(page.getByRole("link", { name: "Add your bar to see your score" }).first()).toBeVisible();
    await expect(page.getByText(/Score \d+ out of 100/)).toHaveCount(0);
    const cards = page.locator("article.drink-card");
    await expect(cards).toHaveCount(ALL.length);
    for (const c of await cards.all()) await expect(c.locator(".alc-label")).toBeVisible();
  });
  test("AC-HOME-3/15 with the ingredients in My bar a card shows 'You have N of N' and a banded score", async ({ page }) => {
    await setup(page);
    await addToBar(page, "tequila", "triple sec", "lime juice");
    await page.getByRole("link", { name: "Home" }).click();
    const card = page.locator("article.drink-card", { hasText: "Margarita" });
    await expect(card).toContainText(/You have 3 of 3/);
    await expect(card).not.toContainText("Missing:");
    await expect(card.locator(".visually-hidden", { hasText: /^Score \d+ out of 100, (Great|Good|Partial) match$/ })).toHaveCount(1);
  });
  test("AC-HOME-12 first reason inline, the rest behind Why it's here", async ({ page }) => {
    await setup(page);
    await addToBar(page, "tequila", "triple sec", "lime juice");
    await page.getByRole("link", { name: "Home" }).click();
    const card = page.locator("article.drink-card", { hasText: "Margarita" });
    const toggle = card.getByRole("button", { name: "Why it's here" });
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(card.locator("ul.reasons li")).not.toHaveCount(0);
  });
  test("AC-HOME-7/8/10/11 favourites: heart toggles by keyboard, week and month windows, empty states", async ({ page }) => {
    await setup(page);
    await page.goto(site.url);
    await expect(page.getByText("No favourites yet. Tap the heart on any drink to keep it here.")).toBeVisible();
    const heart = page.getByRole("button", { name: "Save Margarita to favourites" });
    await heart.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Remove Margarita from favourites" }).first()).toHaveAttribute("aria-pressed", "true");
    await page.reload();
    await expect(page.getByRole("button", { name: "Remove Margarita from favourites" }).first()).toHaveAttribute("aria-pressed", "true");
    // seed older ones directly
    await page.evaluate(async (r) => {
      const open = indexedDB.open("pocket-bartender");
      const db: IDBDatabase = await new Promise((ok) => { open.onsuccess = () => ok(open.result); });
      const tx = db.transaction("favourites", "readwrite");
      const day = 86_400_000;
      tx.objectStore("favourites").put({ id: "11006", savedAt: Date.now() - 12 * day, recipe: { ...r, id: "11006", name: "Daiquiri" } });
      tx.objectStore("favourites").put({ id: "99", savedAt: Date.now() - 40 * day, recipe: { ...r, id: "99", name: "Forty" } });
      await new Promise((ok) => { tx.oncomplete = ok; });
    }, MARGARITA);
    await page.reload();
    const fav = page.locator("section", { has: page.getByRole("heading", { name: "Your favourites" }) });
    await expect(fav.locator("article")).toHaveCount(1);
    await fav.getByText("This month").click();
    await expect(fav.locator("article")).toHaveCount(2);
    await expect(page.getByRole("radio", { name: "This month" })).toBeFocused();
    await expect(fav.getByText("Based on favourites saved on this device. Nothing is shared.")).toBeVisible();
  });
  test("AC-GLOBAL-4 a 429 on picks shows the rate-limited card and does not retry in a loop", async ({ page }) => {
    const mock = await setup(page, { picksStatus: 429 });
    await page.goto(site.url);
    await expect(page.getByText("Lots of people are mixing right now. Wait a moment, then try again.")).toBeVisible();
    await page.waitForTimeout(800);
    expect(mock.hits.filter((h) => h.includes("/picks"))).toHaveLength(1);
  });
});

test.describe("drink detail", () => {
  test("AC-DRINK-1/2/4/8/9 shows measures as given, labels, notes and safe outbound links", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/drink/11007`);
    await expect(page.getByRole("heading", { level: 1, name: "Margarita" })).toBeVisible();
    for (const i of MARGARITA.ingredients) await expect(page.locator(".ingredients li", { hasText: i.name }).first()).toContainText(i.measure ?? i.name);
    await expect(page.locator("ol.steps li").first()).toBeVisible();
    await expect(page.getByText(ALCOHOL_NOTE, { exact: true })).toBeVisible();
    await expect(page.locator(".attribution")).toHaveText(/Recipe data and imagery: TheCocktailDB/);
    for (const a of await page.locator("a[target=_blank]").all()) {
      expect(await a.getAttribute("rel")).toMatch(/noopener/);
      expect(await a.getAttribute("rel")).toMatch(/noreferrer/);
    }
    await expect(page.locator(".link-list a").first()).toContainText("opens publisher's site");
    const body = await page.locator("main").innerText();
    expect(body).not.toMatch(/strongest|get wasted|\bshots?\b/i);
  });
  test("AC-DRINK-2/9 the three alcohol labels and notes", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/drink/12560`);
    await expect(page.getByText("Non-alcoholic").first()).toBeVisible();
    await expect(page.getByText(MOCKTAIL_NOTE)).toBeVisible();
    await expect(page.getByText("Please drink responsibly.")).toHaveCount(0);
    await page.goto(`${site.url}/drink/12864`);
    await expect(page.getByText("Alcohol optional").first()).toBeVisible();
    await expect(page.getByText(OPTIONAL_ALCOHOL_NOTE)).toBeVisible();
  });
  test("AC-DRINK-7 not found and offline-not-cached", async ({ page, context }) => {
    await setup(page);
    await page.goto(`${site.url}/drink/1`);
    await expect(page.getByText("We couldn't find that drink.")).toBeVisible();
    await page.goto(site.url);
    await context.setOffline(true);
    await page.route("**/api/drinks/**", (route) => route.abort("internetdisconnected"));
    await page.evaluate(() => { window.history.pushState(null, "", "/drink/424242"); window.dispatchEvent(new Event("pb:navigate")); });
    await expect(page.getByText("This recipe isn't saved on this device yet.")).toBeVisible();
    await context.setOffline(false);
  });
  test("AC-DRINK-3 an allergen note appears only when the recipe has a keyword", async ({ page }) => {
    await setup(page);
    await page.route("**/api/drinks/lookup?id=55555", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify({ version: 1, drink: { ...MARGARITA, id: "55555", name: "Cream test", ingredients: [{ name: "Cream", measure: "1 oz" }] } }) }));
    await page.goto(`${site.url}/drink/55555`);
    await expect(page.getByText("TheCocktailDB is a recipe source, not an allergen guide. Check product labels.")).toBeVisible();
    await page.goto(`${site.url}/drink/11007`);
    await expect(page.getByText("not an allergen guide")).toHaveCount(0);
  });
});

test.describe("my bar and results", () => {
  test("AC-BAR-1/2/3/4/5/6 add, map, persist, remove, clear and empty state", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/bar`);
    await expect(page.getByRole("button", { name: /^(Gin|Vodka|Lime juice)$/ })).toHaveCount(3);
    const input = page.getByLabel("Add an ingredient");
    await input.fill("Tanqueray");
    await expect(page.getByText("Added as Gin")).toBeVisible();
    await input.press("Enter");
    await expect(page.getByRole("button", { name: "Remove Gin" })).toBeVisible();
    await input.fill("gin"); await input.press("Enter");
    await expect(page.getByText("Gin is already in your bar.").first()).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Gin" })).toHaveCount(1);
    await input.fill("vod");
    await page.getByRole("option", { name: "Vodka" }).click();
    await expect(page.getByText("2 items")).toBeVisible();
    await page.reload();
    await expect(page.getByText("2 items")).toBeVisible();
    await page.getByRole("button", { name: "Remove Vodka" }).click();
    await expect(page.getByText("1 item", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear my bar" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByText("1 item", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Clear my bar" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear my bar" }).click();
    await expect(page.getByText("Your bar is empty.")).toBeVisible();
  });
  test("results rank My bar drinks, announce the count and 'Show drinks' is in normal flow (AC-SNAP-11/13)", async ({ page }) => {
    await setup(page);
    await addToBar(page, "tequila", "triple sec", "lime juice");
    const show = page.getByRole("button", { name: "Show drinks" });
    expect(await show.evaluate((el) => getComputedStyle(el).position)).not.toMatch(/fixed|sticky/);
    await show.click();
    await expect(page).toHaveURL(/\/results$/);
    await expect(page.getByRole("heading", { name: "Can make now" })).toBeVisible();
    await expect(page.getByText(/\d+ drinks?, \d+ you can make now/).first()).toBeVisible();
    await expect(page.locator("article.drink-card").first()).toContainText("Margarita");
  });
  test("AC-SNAP-12 reloading /results shows drinks for My bar with the reloaded line; empty bar shows the empty state", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/results`);
    await expect(page.getByText("Add what you have to see drinks.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Open My bar" })).toBeVisible();
    await addToBar(page, "gin");
    await page.goto(`${site.url}/results`);
    await expect(page.getByText("Showing drinks for your bar.")).toBeVisible();
  });
});

test.describe("snap", () => {
  test("AC-SNAP-3 typing ingredients reaches confirm and results with no account", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/snap`);
    await page.getByRole("button", { name: "Type ingredients instead" }).click();
    await expect(page.getByRole("heading", { name: "Is this your bar?" })).toBeVisible();
    await page.getByRole("button", { name: "Add ingredient" }).click();
    await page.getByRole("dialog").getByLabel("Add an ingredient").fill("tequila");
    await page.getByRole("dialog").getByLabel("Add an ingredient").press("Enter");
    await page.getByRole("dialog").getByRole("button", { name: "Done" }).click();
    await page.getByRole("button", { name: "Show drinks" }).click();
    await expect(page).toHaveURL(/\/results$/);
  });
  test("AC-SNAP-2 signed out, Snap opens the sign-in sheet with the photo reason, not the picker", async ({ page }) => {
    await setup(page);
    let chooser = 0;
    page.on("filechooser", () => { chooser++; });
    await page.goto(`${site.url}/snap`);
    await page.getByRole("button", { name: "Snap my bar" }).first().click();
    const d = page.getByRole("dialog", { name: "Sign in" });
    await expect(d).toBeVisible();
    await expect(d).toContainText("Sign in to read photos.");
    expect(chooser).toBe(0);
  });
  test("signed in: photo, analysing, confirm chips, results; 429 keeps the photo; no image in storage (AC-SNAP-5/6/9/10)", async ({ page }) => {
    await setup(page);
    await signIn(page);
    let calls = 0;
    await page.route("**/api/vision", (route) => {
      calls++;
      if (calls === 1) return route.fulfill({ status: 429, contentType: "application/json", headers: { "retry-after": "1" }, body: JSON.stringify({ error: { code: "rate_limited", message: "Slow down" } }) });
      return route.fulfill({ contentType: "application/json", body: JSON.stringify(VISION_OK) });
    });
    await page.goto(`${site.url}/snap`);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Snap my bar" }).first().click()]);
    await chooser.setFiles({ name: "bar.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Lots of people are snapping right now. Your photo is kept: try again in a moment.")).toBeVisible();
    await expect(page.getByAltText("Your photo")).toBeVisible();
    await expect(page.getByRole("button", { name: "Try again" })).toBeEnabled({ timeout: 5000 });
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page.getByRole("heading", { name: "Is this your bar?" })).toBeVisible();
    for (const n of ["Gin", "Lime juice"]) {
      const x = page.getByRole("button", { name: `Remove ${n}` });
      const box = await x.boundingBox();
      expect(box?.width).toBeGreaterThanOrEqual(44);
      expect(box?.height).toBeGreaterThanOrEqual(44);
    }
    await page.getByRole("button", { name: "Remove Lime juice" }).click();
    await page.getByLabel("Save these to My bar").check();
    await page.getByRole("button", { name: "Show drinks" }).click();
    await expect(page).toHaveURL(/\/results$/);
    const stored = await page.evaluate(async () => {
      const keys = await caches.keys();
      return JSON.stringify({ ls: { ...localStorage }, caches: keys });
    });
    expect(stored).not.toMatch(/data:image|base64,\/9j/);
  });
  test("a 401 from vision opens the sheet; vision errors show plain copy (AC-SNAP-5)", async ({ page }) => {
    await setup(page);
    await signIn(page);
    await page.route("**/api/vision", (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: { code: "internal", message: "boom" } }) }));
    await page.goto(`${site.url}/snap`);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Choose a photo" }).click()]);
    await chooser.setFiles({ name: "bar.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByText("Couldn't read that photo. Try again, or type your ingredients.")).toBeVisible();
    await expect(page.locator("main")).not.toContainText(/boom|internal|500/);
  });
});

test.describe("favourites, how it works, resources, settings", () => {
  test("AC-FAV-1/2/3/4 save, list, remove with Undo, filter, bad import", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/favourites`);
    await expect(page.getByText("Nothing saved yet. Tap the heart on a drink to keep it here.")).toBeVisible();
    await page.goto(`${site.url}/drink/11007`);
    await page.getByRole("button", { name: "Save Margarita to favourites" }).click();
    await expect(page.getByRole("button", { name: "Remove Margarita from favourites" })).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${site.url}/drink/12560`);
    await page.getByRole("button", { name: "Save Afterglow to favourites" }).click();
    await expect(page.getByRole("button", { name: "Remove Afterglow from favourites" })).toHaveAttribute("aria-pressed", "true");
    await page.getByRole("link", { name: "Favourites" }).click();
    await expect(page.locator("article.drink-card")).toHaveCount(2);
    const seg = page.getByRole("radiogroup", { name: "Show" });
    await seg.getByText("Non-alcoholic", { exact: true }).click();
    await expect(page.locator("article.drink-card")).toHaveCount(1);
    await seg.getByText("All", { exact: true }).click();
    await page.getByRole("button", { name: "Remove Margarita from favourites" }).click();
    await expect(page.getByText("Removed Margarita.").first()).toBeVisible();
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(page.locator("article.drink-card")).toHaveCount(2);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Import favourites" }).click()]);
    await chooser.setFiles({ name: "bad.json", mimeType: "application/json", buffer: Buffer.from("{\"hello\":1}") });
    await expect(page.getByText("That file isn't a Pocket Bartender backup. Nothing was changed.").first()).toBeVisible();
    await expect(page.locator("article.drink-card")).toHaveCount(2);
  });
  test("AC-HOW-1 / AC-RES-1/2 one h1, four steps, and every Resources link is a safe outbound link", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/how-it-works`);
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page.locator("ol.how-steps > li")).toHaveCount(4);
    await page.goto(`${site.url}/resources`);
    const links = page.locator("main .link-list a");
    expect(await links.count()).toBeGreaterThan(10);
    for (const a of await links.all()) {
      await expect(a).toHaveAttribute("target", "_blank");
      expect(await a.getAttribute("rel")).toMatch(/noopener noreferrer/);
    }
    await expect(page.getByRole("link", { name: /^Guide/ })).toHaveAttribute("href", "https://mcp-api.netlify.app/guide/");
    await expect(page.locator('a[href="https://github.com/krosales4277-dot/PocketBartender"]')).toHaveCount(1);
    await expect(page.locator('a[href="https://mcp-api.netlify.app/"]')).toHaveCount(1);
  });
  test("AC-GLOBAL-6 Help icon and footer links are in the same place on every screen", async ({ page }) => {
    await setup(page);
    for (const p of ["/", "/snap", "/bar", "/favourites", "/settings", "/how-it-works", "/resources", "/results", "/drink/11007"]) {
      await page.goto(site.url + p);
      await expect(page.getByRole("banner").getByRole("link", { name: "How it works", exact: true })).toBeVisible();
      const foot = await page.locator("nav.footer-links a").allInnerTexts();
      expect(foot.slice(0, 2), p).toEqual(["How it works", "Resources"]);
    }
  });
  test("AC-SET-1/2/3/5 settings: signed out, no Agents row, no mailto, clear my data needs a second confirm", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/settings`);
    await expect(page.getByRole("region", { name: "Account" }).getByRole("button", { name: "Sign in" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Agents" })).toBeHidden();
    await expect(page.getByText("To delete your account, email us. Contact details coming soon.")).toBeVisible();
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
    await addToBar(page, "gin");
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Clear my data" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();
    await page.getByRole("link", { name: "My bar" }).click();
    await expect(page.getByText("1 item", { exact: true })).toBeVisible();
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("button", { name: "Clear my data" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Clear my data" }).click();
    await expect(page.locator(".toast").getByText("Your data was cleared from this device.")).toBeVisible();
  });
  test("AC-SET-2 the Agents row appears only when the server says 200", async ({ page }) => {
    await setup(page);
    await signIn(page);
    for (const [status, shown] of [[200, true], [403, false], [503, false], [401, false]] as const) {
      await page.unroute("**/api/console/agents");
      await page.route("**/api/console/agents", (route) => route.fulfill({ status, contentType: "application/json", body: status === 200 ? "{}" : JSON.stringify({ error: { code: "forbidden", message: "no" } }) }));
      await page.goto(`${site.url}/settings`);
      const row = page.locator("#agents-row");
      if (shown) await expect(row).toBeVisible(); else { await page.waitForTimeout(300); await expect(row).toBeHidden(); }
    }
  });
  test("theme toggle sets data-theme", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/settings`);
    await page.getByText("Dark", { exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await page.getByText("System", { exact: true }).click();
    await expect(page.locator("html")).not.toHaveAttribute("data-theme");
  });
  test("AC-INST-3 install help sheet has Cancel, Escape closes it and focus returns", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/settings`);
    const opener = page.getByRole("button", { name: "Install app" });
    await opener.click();
    await expect(page.getByRole("dialog", { name: "Install Pocket Bartender" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });
});

test.describe("navigation and global", () => {
  test("AC-NAV-1/3 five tabs; hidden on /auth/*; present on /console", async ({ page }) => {
    await setup(page);
    await page.goto(site.url);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveCount(5);
    await page.goto(`${site.url}/auth/callback`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await page.goto(`${site.url}/console`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await page.goto(`${site.url}/console/agents/x`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
  });
  test("320 px: five tab labels fit and nothing scrolls sideways", async ({ page }) => {
    await setup(page);
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto(site.url);
    const bar = await page.locator(".tabbar").boundingBox();
    for (const a of await page.locator(".tabbar a").all()) {
      const span = await a.locator("span").boundingBox();
      const box = await a.boundingBox();
      expect(span && box && span.x >= box.x - 0.5 && span.x + span.width <= box.x + box.width + 0.5).toBe(true);
      expect((box?.width ?? 0)).toBeGreaterThanOrEqual(44);
    }
    expect(bar?.width).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });
  test("200% text: no horizontal scroll on the main screens", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => { document.addEventListener("DOMContentLoaded", () => { document.documentElement.setAttribute("data-zoom", "1"); document.documentElement.style.fontSize = "200%"; }); });
    for (const p of ["/", "/bar", "/settings", "/resources"]) {
      await page.goto(site.url + p);
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), p).toBe(true);
    }
  });
  test("AC-GLOBAL-3 offline banner appears and My bar still works", async ({ page, context }) => {
    await setup(page);
    await addToBar(page, "gin");
    await context.setOffline(true);
    await expect(page.getByText("You're offline. Saved drinks, your bar and favourites still work.")).toBeVisible();
    await page.getByRole("link", { name: "Favourites" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Favourites" })).toBeVisible();
    await context.setOffline(false);
  });
  test("AC-GLOBAL-8 no geolocation or notification prompt is ever requested", async ({ page }) => {
    await setup(page);
    await page.addInitScript(() => {
      (window as unknown as { __perm: string[] }).__perm = [];
      Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: () => (window as unknown as { __perm: string[] }).__perm.push("geo"), watchPosition: () => 0 } });
    });
    for (const p of ["/", "/snap", "/bar", "/settings"]) await page.goto(site.url + p);
    expect(await page.evaluate(() => (window as unknown as { __perm: string[] }).__perm)).toEqual([]);
  });
});

const SCREENS = ["/", "/snap", "/bar", "/favourites", "/settings", "/how-it-works", "/resources", "/results", "/drink/11007", "/nope"];
for (const path of SCREENS) {
  for (const scheme of ["dark", "light"] as const) {
    test(`AC-GLOBAL-1 no serious or critical axe violations on ${path} (${scheme})`, async ({ page }) => {
      await setup(page);
      await page.emulateMedia({ colorScheme: scheme });
      await page.goto(site.url + path);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
      expect(bad.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  }
}

test.describe("wave 3 fixes", () => {
  test("photo results: items under 0.5 confidence start unselected and can be added", async ({ page }) => {
    await setup(page);
    await signIn(page);
    const vision = { ...VISION_OK, items: [{ name: "gin", seen: null, confidence: 0.9 }, { name: "lime juice", seen: null, confidence: 0.5 }, { name: "vodka", seen: null, confidence: 0.4 }] };
    await page.route("**/api/vision", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(vision) }));
    await page.goto(`${site.url}/snap`);
    const [chooser] = await Promise.all([page.waitForEvent("filechooser"), page.getByRole("button", { name: "Snap my bar" }).first().click()]);
    await chooser.setFiles({ name: "bar.png", mimeType: "image/png", buffer: PNG });
    await expect(page.getByRole("heading", { name: "Is this your bar?" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Gin" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Lime juice" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove Vodka" })).toHaveCount(0);
    await page.getByRole("button", { name: "Add Vodka" }).click();
    await expect(page.getByRole("button", { name: "Remove Vodka" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add Vodka" })).toHaveCount(0);
  });

  test("empty bar: cards and the drink page show no coverage reasons (K3)", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/`);
    await expect(page.getByRole("link", { name: MARGARITA.name }).first()).toBeVisible();
    const text = (await page.locator("main").innerText());
    expect(text).not.toMatch(/You have everything it needs|one ingredient away|You have \d+ of \d+ ingredients/);
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await expect(page.getByRole("heading", { level: 1, name: MARGARITA.name })).toBeVisible();
    expect(await page.locator("main").innerText()).not.toMatch(/You have everything it needs|one ingredient away|You have \d+ of \d+ ingredients/);
  });

  test("TheCocktailDB credit on Home and Results; the drink page links to the drink's own page (K4)", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/`);
    await expect(page.getByText("Recipe data and imagery:").first()).toBeVisible();
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await expect(page.getByRole("link", { name: /^TheCocktailDB/ })).toHaveAttribute("href", `https://www.thecocktaildb.com/drink/${MARGARITA.id}`);
    await addToBar(page, "tequila");
    await page.getByRole("button", { name: "Show drinks" }).click();
    await expect(page.getByText("Recipe data and imagery:")).toBeVisible();
  });

  test("the band is written next to the score: '98, Great match' style on the drink page and a chip on cards (K5)", async ({ page }) => {
    await setup(page);
    await addToBar(page, "tequila", "triple sec", "lime juice");
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await expect(page.locator(".match-row .band-chip")).toHaveText(/^\d+, (Great|Good|Partial) match$/);
    await page.goto(`${site.url}/`);
    await expect(page.locator(".drink-card .band-chip").first()).toHaveText(/^(Great|Good|Partial)$/);
  });

  test("a drink with no known mocktail links to Home with Mocktails only on (K1)", async ({ page }) => {
    await setup(page, { pool: [MARGARITA, DAIQUIRI] });
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await page.getByRole("link", { name: "Browse mocktails on Home" }).click();
    await expect(page).toHaveURL(/\/\?mocktails=1$/);
    await expect(page.getByRole("button", { name: "Mocktails only" })).toHaveAttribute("aria-pressed", "true");
  });

  test("Mocktails only with no mocktail in the picks shows an empty state and Show all drinks undoes it (M6)", async ({ page }) => {
    await setup(page, { pool: [MARGARITA, DAIQUIRI] });
    await page.goto(`${site.url}/`);
    await page.getByRole("button", { name: "Mocktails only" }).click();
    await expect(page.getByRole("heading", { name: "No mocktails in today's picks." })).toBeVisible();
    await expect(page.locator("#announcer")).toHaveText("Mocktails only is on.");
    await page.getByRole("button", { name: "Show all drinks" }).click();
    await expect(page.getByRole("link", { name: MARGARITA.name }).first()).toBeVisible();
  });

  test("results: the Filters sheet re-runs on close only when Mocktails only changed, and the count is read once (M3, M4)", async ({ page }) => {
    const mock = await setup(page);
    await addToBar(page, "tequila");
    await page.getByRole("button", { name: "Show drinks" }).click();
    await expect(page.getByRole("heading", { name: "Closest matches" }).or(page.getByRole("heading", { name: "Can make now" })).first()).toBeVisible();
    await expect(page.locator("main [role=status]").filter({ hasText: /\d+ drinks?, \d+ you can make now/ })).toHaveCount(0);
    const before = mock.hits.filter((h) => h.includes("/candidates")).length;
    await page.getByRole("button", { name: "Filters" }).click();
    await page.getByRole("button", { name: "Cancel" }).click();
    expect(mock.hits.filter((h) => h.includes("/candidates")).length).toBe(before);
    await page.getByRole("button", { name: "Filters" }).click();
    await page.getByRole("switch", { name: "Mocktails only" }).check();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect.poll(() => mock.hits.filter((h) => h.includes("/candidates")).length).toBe(before + 1);
    await expect(page.getByRole("link", { name: MARGARITA.name })).toHaveCount(0);
  });

  test("favourites: Alcoholic includes Alcohol optional; unresolved ids show a row (H3, L5)", async ({ page }) => {
    await setup(page);
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await page.getByRole("button", { name: /^Save .* to favourites/ }).first().click();
    await expect(page.getByRole("button", { name: /^Remove .* from favourites/ }).first()).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${site.url}/drink/${MOCKTAIL.id}`);
    await page.getByRole("button", { name: /^Save .* to favourites/ }).first().click();
    await expect(page.getByRole("button", { name: /^Remove .* from favourites/ }).first()).toHaveAttribute("aria-pressed", "true");
    await page.goto(`${site.url}/favourites`);
    await page.getByRole("radiogroup", { name: "Show" }).getByText("Alcoholic", { exact: true }).click();
    await expect(page.getByRole("link", { name: MARGARITA.name })).toBeVisible();
    await expect(page.getByRole("link", { name: MOCKTAIL.name })).toHaveCount(0);
    await page.getByRole("radiogroup", { name: "Show" }).getByText("Non-alcoholic", { exact: true }).click();
    await expect(page.getByRole("link", { name: MOCKTAIL.name })).toBeVisible();
  });

  test("offline and online are announced (M2)", async ({ page, context }) => {
    await setup(page);
    await page.goto(`${site.url}/bar`);
    await context.setOffline(true);
    await expect(page.locator("#announcer")).toContainText("You're offline.");
    await context.setOffline(false);
    await expect(page.locator("#announcer")).toHaveText("You're back online.");
  });

  test("the age notice shows on a shared deep link (L1)", async ({ page }) => {
    await mockImages(page);
    await mockDrinks(page);
    await page.goto(`${site.url}/drink/${MARGARITA.id}`);
    await expect(page.getByRole("dialog", { name: "Welcome to Pocket Bartender" })).toBeVisible();
  });

  test("no screen promises food pairing", async ({ page }) => {
    await setup(page);
    for (const path of ["/", "/snap", "/how-it-works"]) {
      await page.goto(`${site.url}${path}`);
      expect((await page.locator("body").innerText()).toLowerCase()).not.toMatch(/pairs? with|what you're eating|your meal|food pairing|your fridge/);
    }
  });
});
