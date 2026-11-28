# 05 · Testing and accessibility

> Researched 2026-11-28. Tool choices are recommendations **(inference)** unless a source is cited.

## 1. Test pyramid

| Layer | Tool (suggested) | What it covers | Runs |
|---|---|---|---|
| Unit | Vitest | `match.ts` (normalisation, synonyms, coverage, scoring), `measures.ts` (oz/cl/dash parsing), allow-list, path normalisation, cookie sign/verify, proposal state machine, frontmatter parsing + model mapping | every push |
| Contract | Vitest + **recorded fixtures** of TheCocktailDB JSON (`lookup.php?i=11007`, `filter.php?i=Gin`, `search.php?f=s`, empty/`null` results) | Our parser handles real payloads incl. nulls, trailing spaces in measures (`"1 1/2 oz "`), `Optional alcohol` | every push (no live calls in CI) |
| Function | Vitest calling the exported handler with a `Request` and a fake `Context`; `@netlify/blobs` and the Anthropic/GitHub clients mocked | Auth rejects, 429 paths, allow-list rejects, approve flow builds the right GitHub calls in the right order, idempotent background retries | every push |
| Live smoke | A tiny script hitting key `1` endpoints | Upstream schema drift | nightly, non-blocking |
| E2E | Playwright (Chromium + WebKit, phone emulation) against `netlify dev` or a Deploy Preview | Snap → chips → results; mocktail toggle; offline; console login → chat (mocked Claude) → proposal → approve (mocked GitHub) | PRs |
| Accessibility | `@axe-core/playwright` in the E2E suite + manual screen-reader passes | WCAG 2.2 AA | PRs + before release |
| PWA | Chrome DevTools ▸ Application ▸ Manifest (Installability section), real devices | Install, icons, standalone, offline | before release |
| Performance | Lighthouse CI (performance, accessibility, best practices, SEO) | Budgets on mobile | PRs |
| Model quality | Small labelled photo set (eval) | Ingredient detection precision/recall, pairing sanity | when prompts/models change |

Note: **Lighthouse 12 (bundled in Chrome 126) removed the PWA category**, so there's no single "PWA score" any more; verify installability in DevTools and on devices.

## 2. Key test cases

**Matching/scoring**
* Exact match ranks above near-miss; garnish-only misses don't count; staples respected.
* Substitutions (Bourbon for Whiskey) are labelled, never silent.
* Recipes with unparseable measures still rank (neutral balance).
* Mocktail mode never returns `Alcoholic`.
* Empty API result → "no drinks found" UI, no crash, no invented drink.

**Vision**
* Mock Claude responses: good list, empty list, unknown canonical names (must be rejected/flagged), `stop_reason: "refusal"`, `max_tokens`.
* Client resize: a 12 MP photo becomes ≤ 1568 px long edge and < 1 MB.

**PWA / offline (Playwright)**
* `page.setInputFiles('input[type=file]', 'fixtures/bar.jpg')` drives the camera flow.
* `context.setOffline(true)` after a first visit: shell loads, favourites and cached recipes render, `/api/vision` shows an offline message.
* SW update: new build → "Update available" toast.
* Emulate iPhone and Pixel viewports; check safe-area padding and that nothing is hidden under the bottom bar.

**Agent Console security**
* Every console route returns 401 without a valid cookie; tampered HMAC → 401; expired → 401.
* Wrong `Origin` or missing custom header on POST → 403.
* Allow-list fuzz: `../netlify.toml`, `src/../.github/x.yml`, `/etc/passwd`, `src\\a.ts`, `%2e%2e/`, `SRC/a.ts`, NUL bytes, 300-char paths, 11 files, 300 KB file → all rejected at proposal **and** at approve.
* Content with `sk-ant-…` or `github_pat_…` rejected.
* Approve twice concurrently → exactly one commit.
* Base SHA changed → `conflict`, no commit.
* Background function invoked twice for the same job → single set of side effects.
* Build check: grep `dist/` for `sk-ant-`, `github_pat_`, `ANTHROPIC_API_KEY`, `GITHUB_TOKEN` → fail if found.

## 3. Accessibility target: WCAG 2.2 AA

New in WCAG 2.2 (W3C) and how each applies here:

| SC | Level | What it means for Pocket Bartender |
|---|---|---|
| 2.4.11 Focus Not Obscured (Minimum) | AA | Sticky "Snap" bar / bottom nav must not cover the focused element — use `scroll-padding-bottom` |
| 2.4.13 Focus Appearance | AAA | Nice to have: thick, high-contrast focus ring |
| 2.5.7 Dragging Movements | AA | Any swipe/drag (reordering chips, carousels) needs a tap alternative |
| 2.5.8 Target Size (Minimum) | AA | Targets ≥ 24×24 CSS px or enough spacing; we aim for 44×44 on touch **(inference)** |
| 3.2.6 Consistent Help | A | Help/"How to install" link in the same place on every screen |
| 3.3.7 Redundant Entry | A | Don't re-ask for My bar items or preferences in the same session |
| 3.3.8 Accessible Authentication (Minimum) | AA | Console login allows paste and password managers; no puzzles |
| 4.1.1 Parsing | — | Removed in 2.2 |

Project-specific rules **(inference)**:

* **Camera is never the only way in.** Manual ingredient entry with autocomplete is a first-class path.
* Detected-ingredient chips are real buttons with accessible names ("Remove Gin").
* Drink images: `alt` = drink name (the name is the information); decorative ingredient icons `alt=""`.
* Results and streaming chat update an `aria-live="polite"` region ("12 drinks found", "Agent is typing…"); don't announce every token.
* Recipe steps as an ordered list; ingredient + measure as a table or definition list.
* Colour contrast ≥ 4.5:1 for text (dark bar-themed UI is prone to failures); don't use colour alone for "missing" ingredients — add an icon and text.
* Respect `prefers-reduced-motion` and `prefers-color-scheme`; support 200 % text zoom without horizontal scroll.
* Diff view in the console: accessible as text, with +/− markers, not colour only.
* Alcohol labelling and the age notice must be readable by screen readers.

Manual checks before each release: VoiceOver on iPhone (installed PWA and Safari), TalkBack on Android Chrome, keyboard-only on desktop for the console.

## 4. CI outline (GitHub Actions or Netlify build) (inference)

```
npm ci
npm run lint && npm run typecheck
npm run test            # unit + contract + function (Vitest)
npm run build
npm run check:secrets   # grep dist/
npx playwright test     # e2e + axe, against `netlify dev` or the Deploy Preview URL
npx lhci autorun        # Lighthouse CI budgets (mobile)
```

Since agents can't edit `.github/` (see `04-agent-console.md`), CI stays under human control.

## Sources

* W3C WAI, What's new in WCAG 2.2 — https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/
* Chrome DevTools, Debug PWAs (Manifest ▸ Installability) — https://developer.chrome.com/docs/devtools/progressive-web-apps
* Lighthouse PWA category removal (Chrome 126 / Lighthouse 12) — https://developer.chrome.com/blog/new-in-devtools-126 ; https://github.com/GoogleChrome/lighthouse/issues/15535 ; summary https://openpwa.net/reference/performance/lighthouse/
* MDN, Making PWAs installable — https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
* Claude vision limitations — https://platform.claude.com/docs/en/build-with-claude/vision.md
