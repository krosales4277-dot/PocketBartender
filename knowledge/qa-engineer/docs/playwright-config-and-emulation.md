# Playwright: config, projects and device emulation

Source: https://playwright.dev/docs/emulation (read 2026-11-28). Version here: `@playwright/test` 1.63.0.

```ts
import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'Mobile Safari', use: { ...devices['iPhone 13'] } },
  ],
});
```
* Define `viewport` / `isMobile` **after** spreading `devices[...]`, "since devices also define the viewport for that device."
* Other `use` options: `locale: 'en-GB'`, `timezoneId: 'Europe/Paris'`, `permissions: ['geolocation']` with `geolocation: { longitude, latitude }`, `colorScheme: 'dark'`, `offline: true`, `test.use({ javaScriptEnabled: false })`.
* Device descriptors pick a default browser (iPhone → WebKit). To emulate an iPhone viewport/UA in Chromium set `browserName: 'chromium'` after the spread. **Real iOS behaviour needs the WebKit project** (`npx playwright install webkit` in CI) and real devices for install/standalone checks.
* Run with `--trace off` by default; turn traces on only to debug a failure.
