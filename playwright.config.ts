// E2E + accessibility on phone viewports against the built site served like Netlify (scripts/serve-dist.mjs:
// real _headers CSP, _redirects, 404.html). Run `npm run build:app` first. Locally only Chromium is installed;
// CI installs Chromium too. Add WebKit (devices["iPhone 15"]) when the runner has it.
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: "http://127.0.0.1:4173", trace: "off" },
  webServer: { command: "node scripts/serve-dist.mjs 4173", url: "http://127.0.0.1:4173", reuseExistingServer: !process.env.CI },
  projects: [
    { name: "pixel-7", use: { ...devices["Pixel 7"] } },
    { name: "iphone-15-chromium", use: { ...devices["iPhone 15"], browserName: "chromium" } },
  ],
});
