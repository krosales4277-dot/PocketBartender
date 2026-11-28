# Playwright: network mocking, offline and service workers

Sources (read 2026-11-28): https://playwright.dev/docs/network · https://playwright.dev/docs/service-workers

## Mocking
```ts
await page.route('**/api/fetch_data', route => route.fulfill({ status: 200, body: testData }));
await page.route('**/*.{png,jpg,jpeg}', route => route.abort());
const responsePromise = page.waitForResponse('**/api/fetch_data');   // no await before the action
await page.getByText('Update').click();
const response = await responsePromise;
```
`route.fulfill({ json })` sends JSON. Use `context.route()` when the request might come from a service worker.

## Service workers
* "Service workers are only supported on Chromium-based browsers" (for Playwright's SW APIs).
* `serviceWorkers: 'block'` disables them — do this in tests that rely on `page.route`: "If… it appears network events are missing, disable Service Workers."
* `context.serviceWorkers()` lists them; `context.waitForEvent('serviceworker')` waits for registration.
* Requests made **by** the SW are reported on the BrowserContext (`request`, `response`, `requestfailed`), are seen by `browserContext.route()`, and have `request.serviceWorker()` set. Responses served by the SW's fetch handler have `response.fromServiceWorker() === true`.

## Offline
`await context.setOffline(true)` (or `use: { offline: true }`). Test offline only in a context that already has the SW installed and controlling the page.

## Files (camera input)
`await page.setInputFiles('input[type=file]', 'fixtures/bar.jpg')` drives `<input type="file" capture>` (Playwright Input docs).
