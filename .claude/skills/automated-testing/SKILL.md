---
name: automated-testing
description: "Write and run Pocket Bartender's automated tests: Vitest unit, contract (recorded fixtures) and function tests with mocks; Playwright E2E on phone viewports; axe accessibility checks. Use when adding a feature, fixing a bug or reviewing test coverage."
metadata:
  roster-id: S29
  owner: qa-engineer
---

# Automated testing

Plan: `docs/05-testing-and-accessibility.md`.

- **Unit (Vitest):** pure logic: matching, synonyms, scoring, measures parsing, allow-list, path normalisation, cookie sign/verify, frontmatter parsing, model mapping. Fast, no network.
- **Contract:** real API responses saved in `tests/fixtures/<api>/` (TheCocktailDB `lookup`, `filter`, `search?f=`, empty results; Open-Meteo forecast). Parsers must handle nulls and trailing spaces.
- **Function tests:** import the handler, call it with a `Request` and a fake `Context`; mock `@netlify/blobs`, Anthropic and GitHub clients. Assert status codes, bodies and the order of GitHub calls.
- **E2E (Playwright):** Chromium + WebKit, iPhone and Pixel emulation, against `netlify dev` or the Deploy Preview. Camera flow with `setInputFiles`; offline with `context.setOffline(true)`; console flow with mocked Claude/GitHub.
- **Accessibility:** `@axe-core/playwright` on every screen; zero serious/critical violations.
- No live third-party calls in CI. A nightly non-blocking smoke test checks upstream APIs.
- Every bug fix starts with a failing test.
- Name tests by behaviour ("ranks exact matches above near misses").
