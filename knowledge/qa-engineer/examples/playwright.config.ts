// QA example config. Phone projects run on Chromium here because only Chromium is installed in
// this environment; in CI also add WebKit (`npx playwright install webkit`) with devices['iPhone 15'].
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4173", trace: "off" },
  webServer: { command: "node app/server.mjs", url: "http://127.0.0.1:4173", reuseExistingServer: true },
  projects: [
    { name: "pixel-7", use: { ...devices["Pixel 7"] } },
    { name: "iphone-15-chromium", use: { ...devices["iPhone 15"], browserName: "chromium" } },
  ],
});
