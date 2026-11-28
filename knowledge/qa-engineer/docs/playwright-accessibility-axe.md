# Playwright accessibility testing with axe

Source: https://playwright.dev/docs/accessibility-testing (read 2026-11-28). Package: `@axe-core/playwright` (4.14.1 here).

```ts
import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('no automatically detectable accessibility issues', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page })
    .include('#main')                       // optional scoping
    .exclude('#element-with-known-issue')   // optional
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .disableRules(['duplicate-id'])         // only with a written reason
    .analyze();
  expect(results.violations).toEqual([]);
});
```
* Share config with a fixture (`test.extend<{ makeAxeBuilder }>`).
* We also add the `wcag22aa` tag for WCAG 2.2 rules axe supports.
* Caveat from the docs: "Automated accessibility tests can detect some common accessibility problems… But many accessibility problems can only be discovered through manual testing." → VoiceOver/TalkBack passes before releases.

## Gotcha (verified 2026-11-28 with @axe-core/playwright 4.14.1)
Outside the test runner, `AxeBuilder.analyze()` throws "Please use browser.newContext()" if the page came from `browser.newPage()`. Create pages with `const context = await browser.newContext(); const page = await context.newPage();`. (The `{ page }` fixture in `@playwright/test` already does this.)
