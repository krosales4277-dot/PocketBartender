# App flows, states and acceptance criteria

> Owner: `ux-designer-apple-hig` (Wren). Wave 2, binding inputs: D5, D6, D7, D8. Copy for every string lives in `docs/design/copy.md` (keys like `home.top.title`). Visual design is Sable's; build is Kit's (screens) and Theo's (console). Sign-in sheet detail: `docs/design/auth-flows.md` (still valid; this file adds landing pages and the console).
> Rule for QA: every acceptance criterion (AC) has an id. A Playwright test can cite it in its title, for example `AC-HOME-3`.

## 1. Navigation model

**Tab bar (5 tabs, HIG max 5, visible on every screen except under a sheet and on the pages listed in "Tab bar visibility" below):** Home · Snap · My bar · Favourites · Settings. (Knowledge note `hig-tab-bars.md` still lists four tabs; the product has five. Handed off to `meta-agent`.)
Phase 1 had four tabs (no Favourites); Favourites now exists, so it becomes a tab (`routes.ts` and `_redirects` must gain `/favourites`).

| Route | Screen | Needs sign-in | In tab bar |
|---|---|---|---|
| `/` | Home | no | Home |
| `/snap` | Snap (and confirm ingredients) | **yes** for the photo step only; manual entry never | Snap |
| `/bar` | My bar | no | My bar |
| `/favourites` | Favourites | no | Favourites |
| `/settings` | Settings (account, install, privacy, data, Resources link, Agents row for super_admin only) | no | Settings |
| `/drink/:id` | Drink detail (push from any list) | no | (parent tab stays selected) |
| `/results` | Results for My bar, or for the current Snap (push from Snap or My bar). Reload rule below | no | (parent tab) |
| `/how-it-works` | How it works | no | none |
| `/resources` | Resources (all project links) | no | none |
| `/auth/callback`, `/auth/confirm`, `/auth/reset` | Landing pages (section 9) | no | none |
| `/console` | Agent Console list, page title "Agents" | `super_admin` | none (reached from a Settings row that exists only for `super_admin`; not a tab) |
| `/console/agents/:id` | Chat with one agent | `super_admin` | none |
| `/console/proposals/:id` | Proposal and diff | `super_admin` | none |

There is no `/agents` route and no redirect from it (D8 follow-up: URLs are `/console`, `/console/agents/:id`, `/console/proposals/:id`).

**Reload of `/results` (AC-RES-RELOAD):** results are always derived from My bar (stored on the device). The Snap analysis result (chips from a photo) lives in memory only, so after a reload `/results` shows drinks for My bar with the line `results.reloaded`. If My bar is empty it shows `results.empty` with **Open My bar** and **Snap my bar**. No photo or photo-derived list is ever restored from storage (privacy).

### Tab bar visibility
* Hidden on `/console/agents/:id`, `/console/proposals/:id` and the `/auth/*` landing pages (focused tasks, one primary action).
* Shown on the `/console` list and everywhere else.
* AC-NAV-1: With each of those routes loaded, the tab bar is absent (`display: none` or not in DOM) on the first three and present on `/console`, `/`, `/snap`, `/bar`, `/favourites`, `/settings`, `/drink/:id`, `/results`.
* AC-NAV-2: Under a sheet the tab bar is inert/hidden from assistive tech (modal dialog).
* AC-NAV-3: The Settings Agents row is a list row, not a tab; the tab bar always has exactly five items.
* AC-NAV-5 (tab label size, reviewed with Sable): the tab label size is `--tabbar-label-size: max(0.625rem, min(var(--text-caption2), 3.2vw))`. At 320, 360 and 390 px wide the computed label is 11 px (caption2); at 280 px it is 10 px, never smaller. At every width all five labels are fully visible (no ellipsis, no clipping, `scrollWidth <= clientWidth`), icon plus text, contrast at least 4.5:1 in dark, light and forced-colors.
* AC-NAV-6: Clear my bar, Clear my data, Approve and publish and Reject each open a dialog with `role="alertdialog"`, `aria-labelledby` and `aria-describedby`; focus lands on Cancel; Escape cancels and returns focus to the opener.
* AC-NAV-7: Dispatching `pb:open-sign-in` with `reason` of `agents`, `reauth` and `expired` opens one sheet with the matching reason line; `done(true)` is called once after a mocked sign-in and `done(false)` once on Cancel; focus ends on the element `returnFocus()` returns; the event is `defaultPrevented` after the shell handles it.

**Consistent help (WCAG 3.2.6):** every screen has the same two things in the same place.
1. Header, trailing edge: a **Help** icon button (name "How it works") opening `/how-it-works`.
2. Page footer, above the tab bar's safe area: three links in this order: How it works · Resources · Install app (Install app hidden when already installed). Links wrap onto a second line on narrow screens or large text; never truncate, never scroll sideways. Settings repeats all three in the same order.

**Sheets (short tasks):** Sign in (seven modes, see `auth-flows.md`), Add or edit ingredient, Filters, Install help, Confirm it's you (a mode of the Sign in sheet). `<dialog>`, **Cancel top-left**, Done/primary at the bottom, Escape cancels, focus returns to the opener, swipe-down dismisses with a tap alternative (Cancel). **Sheets swap content, never stack:** opening another sheet task from a sheet replaces its content (focus to the new title); a second `dialog[open]` never exists (AC-NAV-4).
**Confirmations are alert-style:** a yes/no question about something that removes or publishes (Clear my bar, Clear my data, Approve and publish, Reject) is a modal `role="alertdialog"` with a title and one line of text, **Cancel** first, the action button last, focus on **Cancel** when it opens, Escape cancels, focus returns to the opener (AC-NAV-6). Task sheets (add ingredient, filters, sign in, install help) stay plain dialogs.
**Sign-in sheet event contract (pages other than the shell ask for the sheet this way):** `window` event `pb:open-sign-in` (constant `OPEN_SIGN_IN_EVENT` in `src/shared/contracts/mount.ts`), `detail: { reason: "agents" | "reauth" | "expired", returnFocus: () => HTMLElement | null, done: (signedIn: boolean) => void }`. The shell opens the one sheet with the matching reason line (`auth.reason.agents` / `auth.reauth.body` / `auth.sessionExpired`), calls `done(true)` after sign-in or `done(false)` on Cancel, and returns focus to `returnFocus()`. The event is cancelable; the shell cancels it to say "handled" (AC-NAV-7).
**Push navigation (drill-down):** list to Drink detail, Snap to Results, `/console` list to `/console/agents/:id` to `/console/proposals/:id`.
**Offline banner position:** a slim banner directly under the header, above page content, not floating over it.
**Focus on navigation:** move focus to the page `h1` (already done in Phase 1; keep).
**Gesture rule:** swipe to remove a chip or favourite always has a visible **Remove** button (WCAG 2.5.7).

### Global states (apply to every screen below)

| State | Behaviour | Copy key |
|---|---|---|
| Loading | Skeleton blocks (no layout shift) plus a polite status "Loading…" for screen readers; after 8 s show the slow note | `global.loading`, `global.loadingSlow` |
| Offline | A slim banner under the header, polite live region, never blocks the screen. Cached drinks, My bar and Favourites still work. Actions that need the network show a disabled button with the reason below it (not a toast) | `global.offline` |
| Network or server error on a list | Inline card with **Try again** (focus moves to the card heading) | `global.error` |
| Rate limited (429) | Inline card: "Too many requests right now." plus a countdown only if `Retry-After` is sent (announced every 15 s, not every second); the button re-enables when it reaches zero. Never lose the user's input | `global.rateLimited` |
| 401 | Open the Sign in sheet (event contract below), retry the original action once after success | `auth.sessionExpired` |
| 403 | Never opens Sign in; shows the screen's own not-allowed copy | `auth.notAllowed` |
| Update available | Toast "Update available. Reload" (Phase 1, keep) | `global.updateAvailable` |

**Global ACs**
* AC-GLOBAL-1: Every screen passes axe with zero serious or critical issues in dark and light, at 390x844 and at 200% text zoom with no horizontal scroll.
* AC-GLOBAL-2: Every interactive element has an accessible name and a target of at least 44x44 CSS px; focus is never hidden under the tab bar (use `scroll-padding-bottom`).
* AC-GLOBAL-3: With the network off, each of Home, My bar, Favourites, Settings, How it works and a previously opened Drink detail loads (cached shell) and shows the offline banner; no raw error text appears.
* AC-GLOBAL-4: A mocked 429 on `/api/drinks/*` and on `/api/vision` shows the rate-limited card, keeps typed input and does not retry in a loop (at most one automatic retry, after `Retry-After`).
* AC-GLOBAL-5: No screen shows an error code, stack trace, token, e-mail of another person, or a model/provider name that is not data from the agent file.
* AC-GLOBAL-6: Help icon and footer links appear in the same order and place on every screen listed in section 1 (checked with a DOM order test).
* AC-GLOBAL-7: With `prefers-reduced-motion: reduce`, no transition longer than a fade is used (visual and computed-style check).
* AC-GLOBAL-8: The app never requests geolocation (`Permissions-Policy` stays `geolocation=()`; no prompt in any flow).

---

## 2. First launch

Job: "Let me in without a wall."
1. One short screen over Home: age notice and **Continue** (text per `firstRun.*`). No sign-in wall; no camera prompt. Shown once (stored on the device); reachable again from Settings > About.
2. Home loads behind it.
3. Sign-in is offered only when needed (Snap photo, Settings > Account). Public screens work without it (D8 #4).

* AC-FIRST-1: A fresh profile sees the age notice before any other content; **Continue** is the only button; after it, reload shows no notice.
* AC-FIRST-2: No camera, notification or location prompt appears on first launch (permission mock records zero requests).
* AC-FIRST-3: Settings > About > "Show age notice again" re-opens it.
* AC-FIRST-4: The notice text matches `firstRun.body` exactly (wording is still open with the lead; copy.md marks it DRAFT).

---

## 3. Home

Job: "What should I drink tonight, and can I make it?"

### Layout (top to bottom; Sable's decision, accepted)
1. Header: title "Pocket Bartender", Help icon. Offline banner (when offline) directly under it.
2. **Snap hero first:** the primary **Snap my bar** button, then **Type ingredients instead** and **Mocktails only** (filter toggle, one tap). The hero is above the lists so the main job needs no scrolling.
3. **Today's top** section (or **Classic picks**, see below), as a vertical stack of compact cards (no horizontal-only scrolling; WCAG 1.4.10 reflow).
4. **Your favourites** section with a two-option control **This week | This month** (a real two-button segmented radio group, default "This week"), compact cards.
5. Footer help links (wrap, section 1), followed by the **TheCocktailDB attribution line** `drink.attribution` ("Recipe data and imagery: TheCocktailDB", link to https://www.thecocktaildb.com/, opens in browser). The same line sits at the foot of Results. Visible without scrolling into any disclosure, 4.5:1 contrast, wraps at 200% text.

### Today's top vs Classic picks (D8 #1)
* Data source flag from the function: `source: "popular" | "classics"`.
* `popular` (Premium key): heading **Today's top**, subline "Popular on TheCocktailDB." (Only a rank order is shown. No popularity numbers, ever.)
* `classics` (free key): heading **Classic picks**, subline "A rotating list of IBA classics, new every day. Not a popularity chart." The word "top" and any ranking numbers (1, 2, 3) are not used in this mode.
* Both modes: up to 5 cards.

### Drink card (used on Home, Results, Favourites)
Content, in reading order:
DOM and reading order (compact card on Home and Favourites, full card on Results):
1. Photo (alt = drink name; fallback tile with a glass icon if no image), drink name as a link to the detail.
2. **Favourite button (heart) immediately after the name link in DOM order**: name "Save {drink} to favourites" / "Remove {drink} from favourites"; `aria-pressed`.
3. Alcohol label: icon + text "Alcoholic" / "Non-alcoholic" / "Alcohol optional" (never colour alone). Unknown or missing `strAlcoholic` shows "Alcoholic" (safe side). Only these three label strings exist (`card.alc.*`).
4. **Score** (0–100, fixed scale: round(raw / 121 x 100), see D8): the number **and its band word are both visible, next to each other** ("98, Great match"; `card.score`), so the band never depends on colour or on a screen reader. Screen readers hear "Score 98 out of 100, Great match" (`card.score.sr`, via `aria-label` on the visible pair, not announced twice). Bands: Great 80 and above, Good 40 and above, Partial below. The meter, if drawn, is `aria-hidden`. Shown only when My bar has at least one item; otherwise replaced by the link "Add your bar to see your score" (goes to My bar).
5. **You have / Missing**: "You have 3 of 4" and "Missing: Triple sec" (icon + text). When My bar is empty: "Needs: Tequila, Lime juice, Triple sec" (required first; garnishes marked "optional").
6. **Reasons** (keys in copy.md, Lou's contract): at most 3, in the table's order, each only when its condition is true. The first reason is inline on the card; the others are behind a **Why it's here** disclosure button (`aria-expanded`, shown only when there is more than one reason). The full list is on the drink detail. Reasons never contain weather, health claims, "strongest", numbers of people, or anything not computed.
7. Alcohol links: for an "Alcoholic" drink with a non-alcoholic match in the results, the link **Try a non-alcoholic pick** (one label for every card); for a drink whose `strAlcoholic` is "Optional alcohol", the text **Works without alcohol** (no link). Otherwise nothing. We never claim a drink can be converted; the pick is a different recipe from TheCocktailDB.

### Favourites this week / this month (D8 #3)
* Source: IndexedDB favourites with `savedAt` timestamps; window = last 7 or last 30 days from now on this device. Newest first, max 5 shown, then "See all favourites".
* Footnote always visible: "Based on favourites saved on this device. Nothing is shared." (privacy-true under D8 #3.)
* States: empty (no favourites at all), empty for the chosen window (has favourites, none in the window), populated, loading (skeleton, short), error (IndexedDB unavailable: "Couldn't open your saved drinks on this device." + Try again).

### States
| State | Design | Copy keys |
|---|---|---|
| Loading | Skeleton cards x3 | `global.loading` |
| Loaded (popular) | As above | `home.top.*` |
| Loaded (classics) | As above | `home.classics.*` |
| Offline, cache has the list | Cached list + offline banner + "Showing saved picks" note | `home.offlineCached` |
| Offline, nothing cached | Empty card with two actions: **Open My bar**, **Open favourites** | `home.offlineEmpty` |
| 429 | Rate-limited card replaces the list; favourites section unaffected | `global.rateLimited` |
| Error | Error card with **Try again**; favourites section unaffected | `home.error` |
| My bar empty | Cards show the "Needs" list instead of score; a banner card "Add what you have to see your score" with **Open My bar** and **Snap my bar** | `home.noBar` |

### ACs
* AC-HOME-1: With a mocked Premium popular response, the section heading is exactly "Today's top". With a free-key response, it is "Classic picks" and the word "top" appears nowhere in the section.
* AC-HOME-2: In either mode, no card shows a number of people, views, ratings, or percentages other than the 0–100 score.
* AC-HOME-3: With My bar containing the required ingredients of a card's drink, the card shows "You have N of N", no "Missing" line, and a score; with one missing, it shows "Missing: {ingredient}" with an icon and text.
* AC-HOME-4: With My bar empty, no card shows a score; each shows "Needs: ..." and the link "Add your bar to see your score".
* AC-HOME-5: Every reason shown matches a template in copy.md and its condition (checked against the fixture). `why.iba` appears only when the record has `strIBA` or tag `IBA` and `source` is not `classics`; `why.balance` shows only a family from sour, dry sour, liqueur sour; there is no `why.preference`.
* AC-HOME-12: A card shows at most 3 reasons in the order allHave/missingOne/missingFew, substitution, iba, balance, classic, popular (`why.pairing` is v1.1 and is never rendered in v1); only the first is visible by default and the rest appear after activating "Why it's here" (`aria-expanded` toggles); with one reason there is no disclosure button.
* AC-HOME-13: The page order is Snap hero, Today's top or Classic picks, favourites, footer (DOM order test); cards on Home and Favourites are the compact variant.
* AC-HOME-14: Within a card the heart button follows the name link in DOM order (tab order name, heart).
* AC-HOME-15: The score shows the number and the band word as visible text, "N, {Great|Good|Partial} match" (for example "98, Great match"), with the band edges at 80 and 40 (fixtures at 79/80 and 39/40). The accessible name is "Score N out of 100, {band} match", read once. The same pair appears on Results and the drink detail.
* AC-HOME-18: Home and Results each show "Recipe data and imagery: TheCocktailDB" as a link to https://www.thecocktaildb.com/ with `target="_blank"`, `rel` containing `noopener noreferrer`, visible text, outside any disclosure, below the footer links on Home and at the foot of the list on Results; with the network off the line is still shown.
* AC-HOME-16: "Try a non-alcoholic pick" appears (same label on every card) only on "Alcoholic" cards with a non-alcoholic match; "Works without alcohol" appears only for strAlcoholic "Optional alcohol"; an unknown strAlcoholic renders "Alcoholic".
* AC-HOME-17: The `home.top.sub` text is exactly "Popular on TheCocktailDB."
* AC-HOME-6: Every card shows an alcohol label text (Alcoholic, Non-alcoholic or Alcohol optional) and the label is not conveyed by colour only (forced-colors screenshot still shows the text and icon).
* AC-HOME-7: Seed three favourites saved 2 days, 12 days and 40 days ago. "This week" lists one, "This month" lists two. Switching the control keeps focus on the control and announces "Showing 2 favourites from the last 30 days".
* AC-HOME-8: With zero favourites the empty state `home.fav.emptyAll` shows; with favourites but none in the window `home.fav.emptyWindow` shows. Both contain a working link or button.
* AC-HOME-9: Offline with a cached list shows the list and the offline banner; offline with no cache shows `home.offlineEmpty`.
* AC-HOME-10: The favourites heart toggles with Enter and Space, exposes `aria-pressed`, and the state persists after reload.
* AC-HOME-11: The segmented control is operable by keyboard (arrow keys or Tab and Space) and by tap, and each option is at least 44 px.

---

## 4. Snap (photo) and Confirm ingredients

Job: "I'm at the counter and want a drink I can make now."
The camera is never the only path. Under the Snap button there is always **Type ingredients instead**.

### Steps
| Step | Screen | Person does | Sees |
|---|---|---|---|
| 1 | Snap | Taps **Snap my bar** | If signed out: Sign in sheet first with reason line "Sign in to read photos. Typing ingredients needs no account." (the sheet has **Type ingredients instead** as its secondary action). After sign-in the sheet closes and the picker opens once without a second tap **only while the browser still counts the tap as recent** (`navigator.userActivation.isActive`); if it is not active (or the browser can't tell), the picker is not forced and Snap shows the visible note `snap.signedInNote` ("Signed in. Tap Snap my bar to choose a photo.") with focus on **Snap my bar**. If signed in: system camera or photo picker opens; no custom permission screen of ours. |
| 2 | Analysing | Waits | Thumbnail, "Looking at your bar…" (status, announced once), **Cancel**. Photo is sent once and not stored (note under the thumbnail). |
| 3 | Confirm ingredients | Fixes chips | Editable chips with **Remove {name}** buttons, **Add ingredient** (sheet), **Show drinks** primary button in the bottom third, **in the page flow** (not a sticky bar; a sticky bottom bar exists only on proposal pages, see 10.4). A "Save these to My bar" checkbox, default off (nothing is saved unless chosen). |
| 4 | Results | Taps Show drinks | Count announced; "Can make now" first; filter button (sheet) with **Mocktails only**; the TheCocktailDB attribution line at the foot of the list (AC-HOME-18). |
| 5 | Drink detail | Taps a card | Section 6. |

Food photo (what you are eating) and food pairing are **v1.1, not in v1**. v1 reads drink ingredients only; there is no "Looks like you're having…" step, no pairing results and no `why.pairing` reason in the UI, How it works or Resources. If a photo shows food and no drink ingredients, v1 treats it as Nothing found. When v1.1 is built: step 3 header changes to "Looks like you're having…", food is never added to My bar, and pairing copy comes from Lou (no invented claims).

### States
| State | Design | Copy keys |
|---|---|---|
| Signed out | Sign in sheet before the picker | `snap.signInReason` |
| Not signed in, offline | Sheet explains offline; **Type ingredients instead** stays enabled | `auth.offline` |
| Camera denied or unavailable (file picker only, desktop) | Button text becomes "Choose a photo"; no error | `snap.chooseInstead` |
| Analysing | Progress text, Cancel | `snap.analysing` |
| Nothing found | Two actions: **Try another photo**, **Type ingredients** | `snap.empty` |
| Not a drink scene (nothing relevant) | Same as Nothing found | `snap.empty` |
| Photo too large or unreadable | "That photo didn't work." plus Try again | `snap.badPhoto` |
| Vision failed or timeout | Retry plus Type ingredients | `snap.failed` |
| Offline | Disabled Snap with reason; **Use My bar** and **Type ingredients** enabled | `snap.offline` |
| 429 | Rate-limited card; keeps the photo thumbnail so the person can retry without re-shooting | `snap.rateLimited` |
| 401 mid-analysis | Sign in sheet; after success, the same photo is re-sent once | `auth.sessionExpired` |
| Daily budget reached (server says budget) | "Photo reading is paused for today. You can still type ingredients." | `snap.budget` |

### ACs
* AC-SNAP-1: From a signed-in launch to Results is at most 4 taps with the camera (mocked) and at most 6 interactions typing.
* AC-SNAP-2: Signed out, tapping Snap opens the Sign in sheet (not the picker). After a mocked sign-in, with `navigator.userActivation.isActive` mocked true, the picker is requested exactly once without another tap on Snap. With it mocked false, no picker is requested, the note `snap.signedInNote` is visible text (not only spoken) and focus is on **Snap my bar**. With the API missing, the picker is attempted at most once and the note is shown. Cancelling the sheet requests no picker.
* AC-SNAP-3: Signed out, **Type ingredients instead** reaches Confirm ingredients and Results with no account.
* AC-SNAP-4: No permission prompt before the tap on Snap; no geolocation request ever.
* AC-SNAP-5: Each state in the table is reachable with mocked `/api/vision` (200 with items, 200 empty, 400, 401, 429, 500, timeout, offline).
* AC-SNAP-6: Every chip has a button named "Remove {name}" of at least 44 px; removal works without drag or swipe (2.5.7).
* AC-SNAP-7: "Looking at your bar…" is in an `aria-live="polite"` region and is announced once, not repeated.
* AC-SNAP-8: My bar is not asked for twice in one session: items already in My bar are pre-selected on Confirm and need no re-entry (3.3.7).
* AC-SNAP-9: On 429 the thumbnail and the chips already entered remain.
* AC-SNAP-10: The photo is not stored: after the flow, IndexedDB, localStorage and Cache Storage contain no image blob (storage inspection test).
* AC-SNAP-11: Results announce "N drinks, M you can make now" via a polite live region.
* AC-SNAP-12: Reloading `/results` after a Snap shows drinks for My bar with `results.reloaded` (or `results.empty` when My bar is empty); no photo-derived chips return and nothing image-like is in storage.
* AC-SNAP-13: **Show drinks** is in normal page flow (computed `position` is not `fixed` or `sticky`) on Snap confirm and My bar.

---

## 5. My bar (manual entry)

Job: "Tell the app once what I own."
* Header: "My bar", count line "12 items".
* **Add ingredient** box at the top (text field with label, suggestions from the TheCocktailDB ingredient list, Enter adds, **Add** button as the tap alternative). Typing a brand ("Tanqueray") shows the canonical name under it: "Added as Gin" (Lou's synonym table; the mapping is always shown, never silent).
* Items shown as chips grouped Spirits, Liqueurs, Mixers, Other (groups only when more than 8 items). Each chip: **Remove {name}**. Staples (ice, water, salt, sugar) toggle under "Always on hand".
* Primary button **Show drinks** (bottom third) goes to Results.
* Secondary: **Snap my bar** (adds from a photo to the list after confirm), **Clear my bar** (alert-style confirm).
* Stored on the device (IndexedDB). Footnote: "Saved on this device only."

### States
| State | Design | Copy keys |
|---|---|---|
| Empty | Teaching state with the three most common starters as tappable suggestions (**Gin**, **Vodka**, **Lime juice**, **Add more**) and Snap/Type options | `bar.empty` |
| Typing, suggestions | Listbox; arrow keys; each option is 44 px | `bar.suggest` |
| No match | "We don't know '{text}' yet." Offer the closest match if there is one ("Did you mean Triple sec?") | `bar.noMatch` |
| Duplicate | "Gin is already in your bar." (polite, no error colour) | `bar.duplicate` |
| Offline | Add and remove still work; suggestions come from the cached list; if no cache, free text is accepted and checked later | `bar.offlineSuggest` |
| Storage unavailable | "Couldn't save on this device. Your list works until you close the app." | `bar.storageFail` |
| Results rate-limited | `global.rateLimited` | |

### ACs
* AC-BAR-1: Add by typing and Enter, and by tapping a suggestion, and by the **Add** button; each adds one chip and announces "Added Gin".
* AC-BAR-2: Typing "Tanqueray" shows "Added as Gin" (mapping text visible, not colour only).
* AC-BAR-3: Items persist after reload and with the network off.
* AC-BAR-4: Remove works by the button; "Clear my bar" asks for confirmation and can be cancelled.
* AC-BAR-5: Empty state shows exactly three starter buttons and both alternatives.
* AC-BAR-6: Adding a duplicate adds nothing and announces `bar.duplicate`.
* AC-BAR-7: The page works with no account, no network and no camera.

---

## 6. Drink detail

Job: "Show me how to make it, and tell me what to know first."
Order of content (reading order = DOM order):
1. Back button (name "Back to {previous screen}").
2. Photo (alt = drink name), name as `h1`, favourite heart.
3. Labels row: Alcohol label (icon + text), glass, category.
4. Score and reasons block (same rules as the card, but **all** reasons that apply are listed, no disclosure; score hidden when My bar is empty: shows the "Needs" list).
5. **Ingredients** list: measure and name, exactly as TheCocktailDB gives them. Have/missing marker per line: icon + text ("You have" / "Missing"), garnish lines tagged "optional". Substitutions: "Using Bourbon for Whiskey (substitution)" shown in the line, never silent (Lou's rule).
6. **Instructions**: ordered list from the record (language the record has; if only English exists, show it as is).
7. **Allergen note** when the ingredient list contains dairy, egg, nuts, or similar (Lou's keyword list): "TheCocktailDB is a recipe source, not an allergen guide. Check product labels."
8. **Alcohol note**, one per label, strings taken from `src/lib/match.ts` (single source): Non-alcoholic shows `MOCKTAIL_NOTE`; Alcohol optional shows `OPTIONAL_ALCOHOL_NOTE`; Alcoholic (and unknown) shows `ALCOHOL_NOTE`, which is "Please drink responsibly." (code wins; shown once, not repeated as a second line). Alcoholic drinks also show the link **See a non-alcoholic alternative** (label key `drink.nonAlcAlt`; card link key `card.nonAlcPick`) when a non-alcoholic recipe exists. We never say a drink can be converted.
9. **Learn the technique** (D5): outbound links list from `src/content/articles.ts`; each reads "{Title} (opens publisher's site)" with `target="_blank" rel="noopener noreferrer"`, an external-link icon with `alt=""`, and the host name in small text. The app never fetches or caches them; the offline state of these links says so.
10. **Attribution**: "Recipe data and imagery: TheCocktailDB" with the link to https://www.thecocktaildb.com/ (opens in browser). Always visible without expanding.

### States
| State | Design | Copy keys |
|---|---|---|
| Loading | Skeleton of photo, title, ingredients | `global.loading` |
| Not found | "We couldn't find that drink." plus **Back to Home** | `drink.notFound` |
| Offline, cached | Full page + offline banner; article links show "Needs internet" hint | `drink.offlineLinks` |
| Offline, not cached | "This recipe isn't saved on this device yet. Open it once while online and it will be here next time." plus **Back** | `drink.offlineMiss` |
| Missing image | Glass icon tile, no broken image | |
| 429 or 5xx | Error card with **Try again** | `global.error` / `global.rateLimited` |
| Incomplete record (no measures) | Show names without measures; never invent a measure | `drink.noMeasure` |

### ACs
* AC-DRINK-1: Page shows ingredients with measures exactly as in the fixture record (string equality), instructions as an ordered list, and the attribution text exactly "Recipe data and imagery: TheCocktailDB".
* AC-DRINK-2: Alcohol label text is present for the three values of `strAlcoholic` (fixtures for each).
* AC-DRINK-3: A recipe with milk, cream, egg or a nut shows the allergen note; one without does not.
* AC-DRINK-4: Every outbound link has `target="_blank"`, `rel` containing `noopener` and `noreferrer`, visible text ending "opens publisher's site" (or "opens in browser" for the attribution link), and the app makes no network request to the publisher origin (network log).
* AC-DRINK-5: Missing measure shows only the ingredient name; no placeholder number or "to taste" is generated.
* AC-DRINK-6: Substitution lines are visibly marked "substitution" in text.
* AC-DRINK-7: Offline-not-cached shows `drink.offlineMiss`; offline-cached shows the recipe.
* AC-DRINK-9: The alcohol note equals `MOCKTAIL_NOTE`, `OPTIONAL_ALCOHOL_NOTE` or `ALCOHOL_NOTE` for the three `strAlcoholic` fixtures (imported constants, not retyped strings); "Please drink responsibly." (which is `ALCOHOL_NOTE`) appears exactly once, and "See a non-alcoholic alternative" appears, only on alcoholic and unknown drinks (the link only when an alternative exists).
* AC-DRINK-10: The detail page lists every applicable reason (no disclosure) in the contract order.
* AC-DRINK-8: No "strongest", "get wasted", shot-count or health-claim wording appears (string denylist on rendered text for all fixtures).

---

## 7. Favourites

* List of all saved drinks, newest first, filter control **All | Alcoholic | Non-alcoholic** (simple three-option radio group).
* **Filter semantics** (from `strAlcoholic`): **All** = everything. **Alcoholic** = "Alcoholic" **plus "Optional alcohol" plus unknown or missing** (anything that might contain alcohol, safe side). **Non-alcoholic** = only strict "Non alcoholic". A drink labelled "Alcohol optional" therefore appears under All and Alcoholic, never under Non-alcoholic. (The Mocktails-only toggle elsewhere is the same strict rule.)
* Each row is a Drink card (compact) with a **Remove from favourites** button (no swipe-only).
* Footer: **Export** and **Import** (file, JSON) for backup; privacy line `fav.local`.
* States: empty (teaching), filtered-empty, loading, storage error, offline (works fully; images may be missing: tile fallback).

ACs
* AC-FAV-1: Heart on any card adds to Favourites, with `savedAt`; the Favourites tab lists it after reload and offline.
* AC-FAV-2: Remove works by the visible button; the list announces "Removed {name}" and offers **Undo** for 15 seconds (Undo is a button, focusable; the toast does not vanish while it has focus or hover); Undo restores the drink with its original `savedAt`.
* AC-FAV-3: Empty state `fav.empty` shows a button to Home.
* AC-FAV-4: Export downloads a JSON file with only drink ids and timestamps; Import of a bad file shows `fav.importBad` and changes nothing.
* AC-FAV-5: The filter keeps its choice while the screen is open and every option is 44 px.
* AC-FAV-6: With fixtures for "Alcoholic", "Optional alcohol", "Non alcoholic" and a record with no `strAlcoholic`: Alcoholic lists three (all but Non alcoholic), Non-alcoholic lists only the strict one, All lists four. The empty-filter text `fav.emptyFiltered` shows when a filter has none.

---

## 8. Settings, How it works, Resources, Install

### Settings (list, grouped)
1. **Account:** signed out shows **Sign in or create account**; signed in shows the email (visible text), **Sign out** (signs out this device only), the sentence "To delete your account, email us." with a mailto link on "Email us" (D8 #12). The support address is a placeholder until the lead supplies it; if none is configured the row shows the sentence with no link plus "Contact details coming soon." (`settings.delete.soon`). Sign out copy says "this device"; while it runs the row reads "Signing out…" and is disabled.
2. **Install app:** shown unless already installed (`display-mode: standalone` or `navigator.standalone`). Opens the Install help sheet (below).
3. **Drinks:** "Mocktails only by default" toggle; "Always on hand" staples.
4. **Your data:** Export, Import, **Clear my data** (alert-style confirm).
5. **About:** How it works, Resources, Privacy notice, Show age notice again, App version.
6. **Agents** row (opens `/console`): the only way in from the UI. Present only after the server confirms `super_admin`; otherwise the row does not exist (no teaser). It is a Settings row, not a tab.

ACs
* AC-SET-1: Signed out, Settings shows Sign in; signed in shows the email and Sign out; Sign out returns to signed-out state and keeps My bar and favourites.
* AC-SET-2: The Agents row is absent for signed-out and `user`, present for `super_admin` (mocked role endpoint).
* AC-SET-3: Clear my data requires a second confirm and can be cancelled; after confirming, My bar, favourites and the age-notice flag are gone and a status message says so.
* AC-SET-4: Install row is hidden when standalone is mocked true.
* AC-SET-5: With a support address configured, "Email us" is a `mailto:` link to it. With none configured, the row shows `settings.delete.soon` and contains no `a[href^="mailto:"]`.
* AC-SET-6: No `mailto:` link with an empty, "undefined" or placeholder address (such as example.com or a "TODO" value) exists in the built output (grep test on the build).

### Install help (sheet)
| Platform | Content | Copy keys |
|---|---|---|
| Chromium with `beforeinstallprompt` | One **Install** button that calls `prompt()`; hidden after `appinstalled`; if the event hasn't fired: show the generic steps | `install.android` |
| iPhone/iPad Safari or other iOS browser (16.4+) | Numbered steps: Share, Add to Home Screen, Add | `install.ios` |
| Desktop or unknown | "Use your browser's install option (address bar or menu)." | `install.desktop` |
| Already installed | Row hidden | |
ACs: AC-INST-1 steps are an ordered list per platform (UA mocked); AC-INST-2 Install button appears only after a mocked `beforeinstallprompt`; AC-INST-3 sheet has Cancel and Escape closes it, focus returns to the opener.

### How it works (`/how-it-works`)
Four short steps with icons plus text (Snap or type, Check the list, See what you can make, Make it). Then "What we don't do" (no photos stored, no location). Link row to Resources. Static content; works offline.
AC-HOW-1: page has one `h1`, an ordered list of four steps, loads offline. AC-HOW-2: no claim about popularity or health.

### Resources (`/resources`)
Reachable from the header Help (via How it works), the footer link and Settings. Content: grouped list of **all project links**, each with a one-line purpose and "opens in browser":
* **Data and images:** TheCocktailDB (https://www.thecocktaildb.com/), its API page (https://www.thecocktaildb.com/api.php).
* **Technique articles (D5):** from `src/content/articles.ts` (Lou), including National Bartending.
* **Guide (D8 #11):** https://mcp-api.netlify.app/guide/ labelled "Guide".
* **Standards used:** IBA official cocktails list (https://iba-world.com/cocktails/all-cocktails/).
* **Project:** source repository and privacy notice (repository URL to be supplied by the lead: PENDING).
* "Links open the publisher's site. We don't copy their articles."
Links come from one list (Lou owns article entries; Kit renders). Wren/Kit must not hard-code a second list.
ACs: AC-RES-1 every anchor has `rel="noopener noreferrer"` and `target="_blank"`; AC-RES-2 the Guide link href equals https://mcp-api.netlify.app/guide/; AC-RES-3 Resources reachable in at most 2 taps from any screen; AC-RES-4 offline the page loads and links carry the offline hint (nothing is fetched).

---

## 9. Sign-in sheet and landing pages

The sheet itself is specified in `docs/design/auth-flows.md` (seven modes that swap content, Google first, errors, copy). Additions here:

### Sheet entry points
Settings, Snap (signed out), any 401, and the Approve re-auth. Header of the sheet shows the **reason line** (`auth.reason.*`) so people know why they are asked. Always a **Cancel**.

### Landing pages (full page, no tab bar, one primary action, `h1` focus)
| Page | States | Copy keys |
|---|---|---|
| `/auth/callback` (Google return) | Signing in (spinner + text, polls up to 10 s), success (redirects to where the person was), failed, cancelled (return without error) | `auth.callback.*` |
| `/auth/confirm` (email link) | Confirming, confirmed, link expired or already used, wrong browser note | `auth.confirm.*` |
| `/auth/reset` (reset link) | Set new password form, saved, link expired, password too weak, offline | `auth.reset.*` |

Rules: no tokens in the visible URL after load (the app clears hash and query via `history.replaceState`); the tab bar is hidden on these pages; every landing page ends with an action row: failure and expired states show **Try again** (or **Send a new link**) and **Go to Home**; success states show **Open Pocket Bartender** or **Go to Home**; if opened outside the installed app: add the line "You can close this tab and go back to the app."

### ACs
* AC-AUTH-1: Sign up, log in, log out, forgot, reset and Continue with Google are all reachable and each shows its copy (mocked Supabase).
* AC-AUTH-2: Sign-up and forgot-password show identical text for known and unknown emails.
* AC-AUTH-3: Email, password fields have visible labels, correct `autocomplete`, accept paste, and the Show password toggle has the name "Show password" and `aria-pressed`.
* AC-AUTH-4: Errors are announced in a polite live region and focus moves to the first field in error; no raw Supabase message appears.
* AC-AUTH-5: `/auth/confirm` with an expired token shows `auth.confirm.expired` and a Send a new link button; with a valid token shows `auth.confirm.done`.
* AC-AUTH-6: `/auth/reset` accepts a valid new password and then shows `auth.reset.done`; a short password shows `auth.weakPassword` inline.
* AC-AUTH-7: After landing, the address bar contains no `access_token`, `refresh_token`, `code` or `token_hash` (URL test).
* AC-AUTH-8: Offline in the sheet shows `auth.offline` and keeps what was typed.
* AC-AUTH-9: 401 on any mocked call opens the sheet, then retries the original call exactly once on success; 403 never opens it.
* AC-AUTH-10: Every `/auth/*` landing state has an action row: failed, cancelled and expired states contain **Try again** (or **Send a new link**) and **Go to Home**; success states contain **Open Pocket Bartender** or **Go to Home**. No tab bar is present.
* AC-AUTH-11: Busy labels: while a mocked request is pending, the primary button is disabled and reads "Signing in…", "Creating account…", "Sending…", "Saving…" or "Confirming…" as per mode (`auth.busy.*`).
* AC-AUTH-12: The same-password reset error reads exactly "That's your current password. Choose a different one."
* AC-AUTH-13: "Check your email" has no "Open Mail" button and no copy in the app says "this phone" (denylist on rendered text; "this device" is used).
* AC-AUTH-14: The sheet has seven modes and never two open dialogs at once (see AC-SHEET-1 in `auth-flows.md`).
* AC-AUTH-15: `/auth/confirm` opened in a different browser from the sign-up (mocked missing code verifier) shows exactly `auth.confirm.otherBrowser` with **Sign in** and **Go to Home**, and does not claim the email is confirmed. `/auth/reset` in that case shows exactly `auth.reset.otherBrowser` with **Send a new link** and **Go to Home**.
* AC-AUTH-16: The "Confirm your email" sheet title is "Confirm your email", its body is exactly `auth.resend.body` and the button is **Resend link**; the inline sign-in error for an unconfirmed email stays `auth.emailNotConfirmed`.
* AC-AUTH-17: While Continue with Google is starting, its button is disabled and reads "Opening Google…" (`auth.busy.google`); returning to the page from the back/forward cache restores the button (no stuck label). While Sign out runs, the row is disabled and reads "Signing out…" (`auth.busy.signOut`).

---

## 10. Agent Console ("Agents")

Audience: the project owner (`super_admin`). Page title "Agents". Routes: `/console` (list), `/console/agents/:id` (chat), `/console/proposals/:id` (proposal). Not in the tab bar; reached from the Settings Agents row or by URL. The tab bar shows on the `/console` list and is hidden on the chat and proposal pages. Plain, readable, keyboard-first (desktop and phone). Wording is plain English, no jargon in headings.

### 10.1 Gate states (first thing every Agents URL resolves)
Order of checks: configured? then signed in? then role?
| State | Trigger | Design | Copy keys |
|---|---|---|---|
| Not configured | Supabase env/public config missing (the app knows at build or from a config check) | Full-page card, no sign-in button; says what is missing in words and where to fix (project owner info only, no values). Links to the repo README setup section. | `agents.notConfigured` |
| Signed out | No session | Card with **Sign in** (opens the sheet with reason `auth.reason.agents`) | `agents.signedOut` |
| Signed in as `user` (403) | Server says 403 | Card: "This area is only for the app owner." with **Back to Home**. No role talk, no retry button, no Sign in button. | `auth.notAllowed` |
| Checking | Role check in flight | Skeleton + "Checking your access…" | `agents.checking` |
| Service down (503) or role check failed | | "Can't check your access right now. Try again in a few minutes." + **Try again** | `agents.checkFailed` |
| Rate-limited (429) | | `global.rateLimited` | |
| `super_admin` | | Agent list (10.2) | |
| Session expired while on the page | 401 | Sheet opens; page content is hidden until success; drafts in the chat input are kept | `auth.sessionExpired` |

ACs
* AC-AG-1: Each row in the table is reachable by mocking config, session, and the `/api/console/agents` response (200, 401, 403, 429, 503).
* AC-AG-2: For 403 the page shows exactly `auth.notAllowed`, has no Sign in button and no link to anything console-related; axe passes.
* AC-AG-3: For not configured, no network request to Supabase or `/api/console/*` is made.
* AC-AG-4: For signed-out, **Sign in** opens the sheet; after mocked success the agent list loads without a manual reload.
* AC-AG-5: The Agents row in Settings never appears before the server confirms the role.
* AC-AG-10: `/console`, `/console/agents/:id` and `/console/proposals/:id` resolve; `/agents` is not a route (404 or Home); the `/console` page title is "Agents"; the tab bar is present on `/console` and absent on the other two.
* AC-AG-11: Back from a chat or proposal returns to `/console`.

### 10.2 Agent list
* Page title "Agents". Sub-line "Your team. Pick one to chat." (13 agents expected; no hard-coded number).
* Each **agent card** (one link target per card, the name is the link; the card is not a nested-link mess):
  1. Name (e.g. as given in the agent file), role line (the agent's `description`).
  2. **Model** (label "Model", value from the agent file as data; never hard-coded in the UI or in docs).
  3. **Personality** (the agent's persona line, 1–2 lines, "Show more" button if clipped).
  4. **Knowledge**: count of notes and examples in its knowledge folder, e.g. "Knowledge: 6 notes, 3 examples", as a disclosure button listing titles (titles only). If the folder doesn't exist: "No knowledge folder yet."
  5. Skills count as text, optional.
* Search box "Filter agents" (name or role). Cards stack in one column on phone, two on wide screens.
* States: loading (skeleton cards), empty ("No agents found. Check that `.claude/agents` exists." owner-level wording), error (Try again), 429, offline ("You're offline. The Agents page needs internet.").

ACs
* AC-AG-6: With a fixture of 13 agents, 13 cards render, each with name, model, personality and knowledge lines; model strings equal the fixture values (nothing hard-coded).
* AC-AG-7: Filter narrows the list and announces "N agents shown".
* AC-AG-8: A card without a knowledge folder shows "No knowledge folder yet."
* AC-AG-9: Whole-card tap target at least 44 px; keyboard focus order is name link, Show more, Knowledge toggle.

### 10.3 Chat (`/console/agents/:id`)
Layout: header with agent name and a **Back to agents** button; message list; input pinned in the bottom third with **Send**. Messages: the person's turns, the agent's turns, tool lines ("Reading src/lib/match.ts…", "Proposal created").
* **Streaming:** text appears progressively; screen readers get a polite live region updated per sentence or every ~1.5 s (chunks, not tokens); a **Stop** button is visible while streaming (tap alternative for Escape).
* **Long jobs:** when the server offers a background job, the card shows "Working on it. This can take a few minutes." with steps from job events; the person can leave and return (state is on the server).
* **Auto-continue:** if the server sends `continue_needed`, show "Still working…" and continue once automatically; after two continues stop and show **Continue** as a button.
* Input keeps its draft on any error.

| State | Design | Copy keys |
|---|---|---|
| Empty chat | One-line prompt, three example starters as buttons | `chat.empty` |
| Sending | Send disabled, message appears, "Thinking…" | `chat.thinking` |
| Streaming | Live text, Stop button | `chat.streaming` |
| Tool activity | Muted lines with icon + text | `chat.tool` |
| Stopped by person | "Stopped." partial text kept | `chat.stopped` |
| Error mid-stream | "The reply was cut off." with **Try again** (resends last message) and the partial text kept | `chat.cutOff` |
| Error before start | "Couldn't reach {agent}." with **Try again** | `chat.failed` |
| Rate limited (429) | Countdown only if provided; draft kept | `global.rateLimited` |
| Budget exhausted (server says daily or monthly budget) | Input disabled, explanation, no Try again loop, link to Settings > "Budgets" is not offered; owner text says where to raise it (Claude Console) | `chat.budget` |
| Message too long | Inline counter near the limit; Send disabled over it | `chat.tooLong` |
| Offline | Input disabled with reason; draft kept | `chat.offline` |
| 401 | Sheet; resend once | `auth.sessionExpired` |
| 403 | Gate state `auth.notAllowed` | |
| Refusal from the model | Shown as the agent's message, with a quiet note "The agent declined this request." | `chat.declined` |

ACs
* AC-CHAT-1: With a mocked SSE stream, text grows progressively; the live region receives updates at most once per 1 s (count mutations) and the final text is complete.
* AC-CHAT-2: **Stop** aborts the request and keeps partial text with `chat.stopped`.
* AC-CHAT-3: Mocked mid-stream error shows `chat.cutOff`; **Try again** resends the last user message exactly once.
* AC-CHAT-4: Budget response disables input, shows `chat.budget`, and no automatic retry occurs (request count stays 1).
* AC-CHAT-5: 429 keeps the draft; 401 re-sends once after sign-in; offline disables input and keeps the draft.
* AC-CHAT-6: Whole chat is keyboard operable: Enter sends (Shift+Enter newline), Escape stops streaming, focus returns to the input after a reply.
* AC-CHAT-7: Tool lines use text, not colour only.
* AC-CHAT-8: Agent text is rendered as text, never as HTML (injection test with `<img onerror>` fixture renders literally).

### 10.4 Proposal and diff (`/console/proposals/:id`)
When a chat produces a proposal, a card appears in the chat ("Proposal: {summary}") with **Review changes**.
Screen:
1. Summary (from the agent), status chip with text (Pending, Approving, Committed, Rejected, Conflict, Failed), created time, agent name.
2. **Files list**: path, action word (Create, Update, Delete) with icon + text, lines added and removed counts.
3. **Diff per file**: unified diff in a monospaced block, each line prefixed `+` (added) or `-` (removed) or a space, with a visible gutter; colour only as reinforcement. Long diffs collapse after 200 lines with **Show all** button. Horizontal scroll inside the code block only (page itself does not scroll sideways).
4. **Checks** list: result of server content checks and path allow-list in words ("All paths are allowed", "No secrets found"), failed checks shown as blockers with the reason; **Approve** is disabled while a blocker exists with the reason next to it.
5. Actions in a **sticky bottom bar** (the only sticky action bar in the app): **Approve** (primary) and **Reject** (secondary; opens an alert-style confirm "Reject this proposal?" with **Cancel** and **Reject**; no reason field in v1). The page has bottom padding and `scroll-padding-bottom` so focus is never hidden under the bar (2.4.11).
6. No base-commit line in v1 (dropped; the server still checks for conflicts, see Conflict in 10.5).

States: loading, not found (`proposal.notFound`), already decided (buttons replaced by the outcome), checks failed, offline (read-only, Approve disabled with reason), **Approve not switched on** (below), 403/401 as gate.

**Approve not switched on (server switch `CONSOLE_APPROVE_ENABLED`, off until the sandboxed build lands):** when the server says approving is disabled, the proposal is fully readable and **Reject** works, but **Approve** is disabled (not hidden) with the adjacent reason `proposal.approveOff`: "Approve isn't switched on yet. You can review the change and reject it." (`aria-describedby`, visible text, a status line not an error). No sign-in or re-auth prompt is shown for it, no request to approve is ever sent, and the confirm sheet cannot be opened. When the switch is on, nothing about it is shown.

ACs
* AC-PROP-1: Diff renders for create, update and delete fixtures; every added line starts with `+` and removed with `-` in the text content (copy-paste test), not by colour only.
* AC-PROP-2: A proposal with a failed content check shows the blocker text and a disabled Approve with an adjacent reason (`aria-describedby`).
* AC-PROP-3: Diff block is keyboard-scrollable (`tabindex=0`, label "Changes in {path}") and the page has no horizontal scroll at 390 px.
* AC-PROP-4: Reject opens an alert-style confirm with Cancel and Reject and no text field; after rejecting, status shows Rejected and Approve is gone.
* AC-PROP-7: With the server reporting approve disabled (mocked), the proposal shows `proposal.approveOff` exactly, Approve is disabled and described by it, Reject is enabled, no approve request is sent on any key or click, and no re-auth sheet opens. With it enabled, the text is absent.
* AC-PROP-8: No "Based on main at" line and no Reason field exist on the proposal page or the Reject confirm (string denylist).
* AC-PROP-5: Status chip text matches the server status in all six states.
* AC-PROP-6: The Approve and Reject bar is sticky on `/console/proposals/:id`, and a focused diff block or checks item is never covered by it.

### 10.5 Approve and "Confirm it's you"
Flow:
1. Person taps **Approve**. Alert-style confirmation: "Approve and publish?" explains: "This commits the changes to the live site (main). The site rebuilds in a minute or two." Buttons **Cancel** and **Approve and publish**. States the file count (no commit sha). Only reachable when Approve is switched on (10.4).
2. If the server answers `reauth_required` (last sign-in older than 5 minutes): sheet **Confirm it's you** (email read-only, Continue with Google or password), opened through `pb:open-sign-in` with reason `reauth`. Password: success runs Approve again automatically, once. **Google:** re-auth is a full-page round trip to Google and back to the proposal, so the automatic retry cannot survive it; after returning, the person lands on the same proposal with `approve.reauthDone` ("You're signed in again. Tap Approve to continue.") and **may need to tap Approve a second time**. This is accepted for v1. Cancel returns to the proposal, unchanged.
3. While running: button shows "Publishing…", is disabled, status polite message.
4. Outcome screens (inline on the proposal page, with the result announced and focus on the outcome heading):

| Outcome | Design | Copy keys |
|---|---|---|
| Committed | Success card: "Published." with commit short sha as a link to the commit on GitHub (opens in browser) and link to the Netlify deploy list if the function provides one; note "The site is rebuilding." | `approve.committed` |
| Conflict | "Main changed since this was proposed." explains nothing was published; button **Ask the agent to update it** (opens chat with a prefilled message the person can edit) and **Back to proposals** | `approve.conflict` |
| Rejected by checks (server re-validation fails, for example a path not allowed) | "Not published. A safety check failed." plus the reason in plain words; no override button | `approve.blocked` |
| Failed (GitHub or server error) | "Couldn't publish. Nothing was changed." plus **Try again**; if the status is unknown ("Approving" stuck) show **Check status** | `approve.failed` |
| Already approved (double-click or second device) | "Already published." with the same commit link | `approve.already` |
| Re-sign-in cancelled | Back to proposal, status Pending, no message besides polite "Cancelled." | `approve.cancelled` |
| Re-sign-in failed | `auth.reauth.failed` in the sheet, stays open | |
| Offline | Approve disabled with reason | `approve.offline` |
| 429 | `global.rateLimited` in the sheet; no publish happened | |

ACs
* AC-APR-1: Approve with a mocked `reauth_required` opens "Confirm it's you"; after mocked password success, exactly one more approve request is sent and the committed outcome is shown.
* AC-APR-2: With a fresh sign-in (under 5 minutes), no re-auth sheet appears.
* AC-APR-3: Committed shows a link whose href contains the commit sha and opens in a new tab with `noopener noreferrer`.
* AC-APR-4: Conflict, blocked, failed, already-approved, cancelled each render their copy and never show a raw error body.
* AC-APR-5: Double-activating **Approve and publish** sends one request (button disabled after first activation).
* AC-APR-6: Focus moves to the outcome heading and the outcome is announced (`role="status"` or alert for failures).
* AC-APR-7: Cancel at any sheet returns focus to the Approve button and sends nothing.
* AC-APR-8: The Approve confirm states the target (main) and the file count in text before the final button, and contains no commit sha.
* AC-APR-9: Re-auth with Google (mocked redirect round trip) returns to the same proposal, shows `approve.reauthDone`, sends no approve request by itself, and a single further tap on Approve and publish sends exactly one. Re-auth with a password sends one automatic retry (AC-APR-1).

---

## 11. Cross-cutting acceptance checklist for Pip

1. Each AC id above becomes one Playwright test title; where an AC needs a mock, use the fixtures named in the AC.
2. axe on every route and every sheet, dark and light, Pixel 7 and iPhone 15 emulation.
3. Keyboard-only pass of the sign-in sheet and the whole Agents area (desktop viewport).
4. Manual VoiceOver and TalkBack pass before release: Home, Snap flow, Drink detail, sign-in, Approve.
5. A string-denylist unit test over all rendered copy: weather terms (D6), "strongest", "get wasted", "drink up", health claims, model names or IDs, "TODO".
6. Open items for the lead are listed in `docs/design/copy.md` under "Open wording".
