# QA examples

A tiny fixture app (`app/`) and three Playwright specs that show what good tests look like:

| Spec | Shows |
|---|---|
| `tests/01-snap-flow.spec.ts` | Camera input with `setInputFiles`, mocking `/api/vision` with `page.route` + `route.fulfill({ json })`, waiting for a response, role-based locators, the failure path |
| `tests/02-accessibility.spec.ts` | `@axe-core/playwright` with WCAG 2.0/2.1/2.2 A+AA tags, plus a 44 px target check axe doesn't do |
| `tests/03-axe-catches-regressions.spec.ts` | Proves the a11y check has teeth: injected regressions are flagged |

Run: `npx playwright test --trace off` from this folder (8 tests: Pixel 7 and an iPhone 15 viewport, both on Chromium here; add WebKit in CI).
