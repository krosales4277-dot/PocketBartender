// Sign-in wired into the app shell (D7): Settings > Account, the sheet in a <dialog>, /auth/* landing pages.
// Supabase is mocked with page.route on a fake project URL; the app is built with fake public config.
import { test, expect, type Page, type Route } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { FAKE_KEY, FAKE_REF, FAKE_SUPABASE_URL, startSite, type Site } from "./support/site";
import { signIn } from "./support/mocks";
import { OPEN_SIGN_IN_EVENT } from "../../src/shared/contracts/mount";

const EMAIL = "sam@example.test";
const PASSWORD = "correct horse battery";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function session() {
  const now = Math.floor(Date.now() / 1000);
  const user = { id: "00000000-0000-4000-8000-000000000001", aud: "authenticated", role: "authenticated", email: EMAIL, app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
  const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ sub: user.id, aud: "authenticated", role: "authenticated", exp: now + 3600, email: EMAIL })}.sig`;
  return { access_token: token, token_type: "bearer", expires_in: 3600, expires_at: now + 3600, refresh_token: "refresh-fake", user };
}

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS" };
const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });

/** Mock the Supabase Auth API the app talks to. Records what was called. */
async function mockSupabase(page: Page, opts: { signInFails?: boolean } = {}): Promise<string[]> {
  const calls: string[] = [];
  await page.route(`${FAKE_SUPABASE_URL}/auth/v1/**`, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    const name = `${req.method()} ${url.pathname.replace("/auth/v1", "")}${url.searchParams.get("grant_type") ? `?grant_type=${url.searchParams.get("grant_type")}` : ""}`;
    calls.push(name);
    if (name.startsWith("POST /signup")) return json(route, { id: "00000000-0000-4000-8000-000000000002", aud: "authenticated", email: EMAIL, identities: [], app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" });
    if (name === "POST /token?grant_type=password") {
      return opts.signInFails ? json(route, { code: 400, error_code: "invalid_credentials", msg: "Invalid login credentials" }, 400) : json(route, session());
    }
    if (name === "POST /token?grant_type=pkce") return json(route, session());
    if (name === "POST /token?grant_type=refresh_token") return json(route, session());
    if (name.startsWith("POST /logout")) return route.fulfill({ status: 204, headers: CORS });
    if (name.startsWith("GET /user")) return json(route, session().user);
    return json(route, { code: 404, msg: "not mocked" }, 404);
  });
  return calls;
}

async function noSeriousAxe(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  const bad = results.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  expect(bad.map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
}

function watch(page: Page): string[] {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`); });
  return problems;
}

test.describe("with sign-in configured (fake Supabase, mocked)", () => {
  let site: Site;
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    site = await startSite({ VITE_SUPABASE_URL: FAKE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY: FAKE_KEY });
  });
  test.afterAll(async () => { await site.stop(); });
  // The first-launch welcome card is not what these tests are about.
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => { window.localStorage.setItem("pb.ageNotice.v1", "seen"); }); });

  test("Settings shows Account with Sign in and Create account; the sheet is a real modal dialog", async ({ page }) => {
    const problems = watch(page);
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    const account = page.getByRole("region", { name: "Account", exact: true });
    await expect(account.getByRole("button", { name: "Sign in" })).toBeVisible();
    const opener = account.getByRole("button", { name: "Create account" });
    await opener.focus();
    await page.keyboard.press("Enter");

    const dialog = page.getByRole("dialog", { name: "Create account" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("heading", { name: "Create account" })).toBeFocused();
    // Cancel is the first focusable control; the Continue with Google button is inside the sheet.
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    await expect(dialog.getByRole("button", { name: /Continue with Google/ })).toBeVisible();
    // Tab never leaves the dialog, forwards or backwards.
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
    }
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press("Shift+Tab");
      expect(await page.evaluate(() => !!document.activeElement?.closest("dialog"))).toBe(true);
    }
    // The page behind is inert: the tab bar can't be reached by assistive tech or the keyboard.
    await expect(page.getByRole("link", { name: "Home" }).click({ trial: true, timeout: 1000 })).rejects.toThrow();
    await noSeriousAxe(page);

    await page.keyboard.press("Escape");
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
    expect(problems).toEqual([]);
  });

  test("Cancel closes the sheet and returns focus to the opener; modes swap in one dialog", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    const opener = page.getByRole("region", { name: "Account", exact: true }).getByRole("button", { name: "Sign in", exact: true });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("dialog", { name: "Create account" })).toBeVisible();
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test("create account shows the check-your-email state", async ({ page }) => {
    const calls = await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    await page.getByRole("button", { name: "Create account" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Create account" }).last().click();
    await expect(dialog.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expect(dialog).toContainText(EMAIL);
    expect(calls.some((c) => c.startsWith("POST /signup"))).toBe(true);
    await noSeriousAxe(page);
  });

  test("AC-AUTH-13: the check-your-email text says this device, never this phone", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    await page.getByRole("button", { name: "Create account" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Create account" }).last().click();
    await expect(dialog.getByRole("heading", { name: "Check your email" })).toBeVisible();
    await expect(dialog).not.toContainText("this phone");
    await expect(dialog).not.toContainText("Open Mail");
  });

  test("sign in updates Settings with the email; Sign out returns to signed out", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    await page.getByRole("region", { name: "Account", exact: true }).getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Sign in", exact: true }).last().click();

    await expect(page.locator("dialog")).toHaveCount(0);
    const account = page.getByRole("region", { name: "Account", exact: true });
    await expect(account).toContainText(`Signed in as ${EMAIL}`);
    await expect(account.getByRole("button", { name: "Sign in", exact: true })).toHaveCount(0);
    await noSeriousAxe(page);

    // The session survives a reload (localStorage), then Sign out clears it on this device.
    await page.reload();
    await expect(account).toContainText(EMAIL);
    await account.getByRole("button", { name: "Sign out" }).click();
    await expect(account.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
    await expect(account).not.toContainText(EMAIL);
    await expect(account.getByRole("heading", { name: "Account", exact: true })).toBeFocused();
    await expect(page.getByRole("status").filter({ hasText: "signed out" })).toHaveCount(1);
  });

  // The shared sign-in request (src/shared/contracts/mount.ts): the Agents page asks, the shell opens one sheet and reports back once.
  async function requestSignIn(page: Page, reason: "agents" | "reauth" | "expired"): Promise<boolean> {
    return page.evaluate(([name, why]) => {
      const w = window as unknown as { __done?: boolean[] };
      w.__done = [];
      const ev = new CustomEvent(name as string, { cancelable: true, detail: { reason: why, returnFocus: () => document.querySelector("h1"), done: (ok: boolean) => { w.__done?.push(ok); } } });
      window.dispatchEvent(ev);
      return ev.defaultPrevented;
    }, [OPEN_SIGN_IN_EVENT, reason]);
  }
  const doneCalls = (page: Page) => page.evaluate(() => (window as unknown as { __done?: boolean[] }).__done ?? []);

  test("pb:open-sign-in (agents) opens exactly one sheet with the Agents reason, and done(false) is called once on cancel", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    expect(await requestSignIn(page, "agents")).toBe(true);
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await expect(dialog).toContainText("Sign in to open the Agents page.");
    expect(await doneCalls(page)).toEqual([]);
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(page.locator("dialog")).toHaveCount(0);
    expect(await doneCalls(page)).toEqual([false]);
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeFocused();
  });

  test("pb:open-sign-in (expired) shows the session-expired line; the old pb:open-signin name does nothing", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/settings`);
    await requestSignIn(page, "expired");
    await expect(page.getByRole("dialog", { name: "Sign in" })).toContainText("You've been signed out. Sign in to continue.");
    await page.keyboard.press("Escape");
    await expect(page.locator("dialog")).toHaveCount(0);
    expect(await doneCalls(page)).toEqual([false]);
    await page.evaluate(() => { window.dispatchEvent(new CustomEvent("pb:open-signin", { cancelable: true, detail: { reason: "agents", done: () => undefined } })); });
    await expect(page.locator("dialog")).toHaveCount(0);
  });

  test("pb:open-sign-in (reauth) opens 'Confirm it's you' with the email read-only; signing in calls done(true) once", async ({ page }) => {
    await signIn(page);
    await page.goto(`${site.url}/settings`);
    await expect(page.getByRole("region", { name: "Account", exact: true })).toContainText("sam@example.test");
    await requestSignIn(page, "reauth");
    await expect(page.locator("dialog[open]")).toHaveCount(1);
    const dialog = page.getByRole("dialog", { name: "Confirm it's you" });
    await expect(dialog.getByLabel("Email")).toHaveAttribute("readonly", "");
    await expect(dialog.getByLabel("Email")).toHaveValue("sam@example.test");
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await expect(page.locator("dialog")).toHaveCount(0);
    expect(await doneCalls(page)).toEqual([true]);
  });

  test("Sign out keeps focus on the button while it works (aria-disabled, not disabled)", async ({ page }) => {
    await signIn(page);
    await page.goto(`${site.url}/settings`);
    const account = page.getByRole("region", { name: "Account", exact: true });
    const out = account.getByRole("button", { name: "Sign out" });
    await out.focus();
    // Read the state in the same task as the click: the button is aria-disabled with the new label and still has focus.
    const during = await out.evaluate((el) => { (el as HTMLElement).click(); return { aria: el.getAttribute("aria-disabled"), text: el.textContent, disabled: (el as HTMLButtonElement).disabled, focused: document.activeElement === el }; });
    expect(during).toEqual({ aria: "true", text: "Signing out…", disabled: false, focused: true });
    await expect(account.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  });

  test("Snap after sign-in with no userActivation API: visible note, Snap focused (H2)", async ({ page }) => {
    await mockSupabase(page);
    await page.addInitScript(() => { Object.defineProperty(Navigator.prototype, "userActivation", { get: () => undefined }); });
    await page.goto(`${site.url}/snap`);
    await page.getByRole("button", { name: "Snap my bar" }).first().click();
    const dialog = page.getByRole("dialog", { name: "Sign in" });
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill(PASSWORD);
    await dialog.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await expect(page.locator("dialog")).toHaveCount(0);
    await expect(page.locator(".field-note").getByText("Signed in. Tap Snap my bar to choose a photo.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Snap my bar" }).first()).toBeFocused();
  });

  test("a failed sign-in shows friendly copy, never the raw message", async ({ page }) => {
    await mockSupabase(page, { signInFails: true });
    await page.goto(`${site.url}/settings`);
    await page.getByRole("region", { name: "Account", exact: true }).getByRole("button", { name: "Sign in", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Email").fill(EMAIL);
    await dialog.getByLabel("Password").fill("wrong password");
    await dialog.getByRole("button", { name: "Sign in", exact: true }).last().click();
    await expect(dialog.locator(".auth-status.is-error, .auth-field-error:not([hidden])").first()).toBeVisible();
    await expect(dialog).not.toContainText("Invalid login credentials");
    await expect(page.locator("dialog[open]")).toHaveCount(1);
  });

  test("/auth/callback with a code signs in, strips the code from the URL", async ({ page }) => {
    await mockSupabase(page);
    await page.addInitScript((ref) => { localStorage.setItem(`sb-${ref}-auth-token-code-verifier`, JSON.stringify("v".repeat(48))); }, FAKE_REF);
    await page.goto(`${site.url}/auth/callback?code=abc123`);
    await expect(page).toHaveURL(`${site.url}/`);
    expect(page.url()).not.toMatch(/[?&#](code|access_token|refresh_token|token_hash)=/);
    await page.goto(`${site.url}/settings`);
    await expect(page.getByRole("region", { name: "Account", exact: true })).toContainText(EMAIL);
  });

  test("/auth/* landing pages have no tab bar, clean the URL and pass axe", async ({ page }) => {
    await mockSupabase(page);
    for (const path of ["/auth/confirm?token_hash=abc&type=signup", "/auth/reset?code=zzz"]) {
      await page.goto(`${site.url}${path}`);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
      await expect(page).toHaveURL(/\/auth\/(confirm|reset)$/);
      await noSeriousAxe(page);
    }
  });

  test("leaving /auth/* by a link brings the tab bar back", async ({ page }) => {
    await mockSupabase(page);
    await page.goto(`${site.url}/auth/reset`);
    await expect(page.getByRole("navigation", { name: "Main" })).toBeHidden();
    await page.evaluate(() => { history.pushState(null, "", "/settings"); dispatchEvent(new PopStateEvent("popstate")); });
    await expect(page.getByRole("navigation", { name: "Main" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  });
});

test.describe("without sign-in config (no VITE_SUPABASE_* at build)", () => {
  let site: Site;
  test.beforeAll(async () => {
    test.setTimeout(180_000);
    site = await startSite({});
  });
  test.afterAll(async () => { await site.stop(); });
  // The first-launch welcome card is not what these tests are about.
  test.beforeEach(async ({ page }) => { await page.addInitScript(() => { window.localStorage.setItem("pb.ageNotice.v1", "seen"); }); });

  test("Settings says sign-in isn't set up and every screen still works", async ({ page }) => {
    const problems = watch(page);
    await page.goto(`${site.url}/settings`);
    const account = page.getByRole("region", { name: "Account", exact: true });
    await expect(account).toContainText("Sign-in isn't set up yet");
    await expect(account.getByRole("button")).toHaveCount(0);
    await noSeriousAxe(page);

    const nav = page.getByRole("navigation", { name: "Main" });
    for (const [tab, heading] of [["Snap", "Snap"], ["My bar", "My bar"], ["Home", "Pocket Bartender"], ["Settings", "Settings"]] as const) {
      await nav.getByRole("link", { name: tab }).click();
      await expect(page.getByRole("heading", { level: 1, name: heading })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });

  test("/auth/callback says sign-in isn't set up instead of failing", async ({ page }) => {
    const problems = watch(page);
    await page.goto(`${site.url}/auth/callback?code=abc`);
    await expect(page.getByText("Sign-in isn't set up yet")).toBeVisible();
    await expect(page).toHaveURL(`${site.url}/auth/callback`);
    expect(problems).toEqual([]);
  });
});
