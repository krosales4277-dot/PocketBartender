# ADR 0002: Routes, endpoints and contracts for the full app

## Status
Proposed (2026-11-28) by `software-architect` (Ines) for wave 2 of the full build. It applies the lead's decisions D1–D8 and is binding on the shapes in `src/shared/contracts/`. It becomes Accepted after the review round with `security-expert` (Vera) and `netlify-engineer` (Ruben), and after Felix, Theo, Juno, Lou and Kit confirm their modules match (or propose a change here first).

## Context
Phase 1 left us an app shell with four tabs, no endpoints and no shared contracts. In wave 2, five experts write modules at the same time: drinks and vision functions (Felix), the Agent Console (Theo), sign-in (Juno), scoring and reasons (Lou), and screens (Kit). They need one agreed list of routes, endpoints and JSON shapes, or they will drift apart.

These are the constraints, all already decided:

* **D1:** a static front end, Netlify Functions and Netlify Blobs. No servers of our own. Since D7, Supabase is the only other service.
* **D3, D8 #5:** the Free plan allows two rate-limit rules. One goes on `/api/vision` and one on `/api/drinks/*`.
* **D8 #4:** the drinks endpoints are public, `/api/vision` needs a signed-in user, and the console needs `super_admin`.
* **D8 #1–3:** daily picks are "popular" only with a Premium key, otherwise "Classic picks". We never show popularity numbers. Favourites stay on the device.
* **D8 #10:** the build checks the routes and the console allow-list.
* **Netlify limits:** 60 s for sync and streaming functions, 15 min for background functions, 6 MB buffered payloads. `_headers` don't apply to function responses.

An installed PWA can run old code for days, so contracts must be versioned.

## Decision

### 1. App routes (`src/shared/contracts/routes.ts` → `APP_ROUTES`)

| Route | Screen | Needs | Mount |
|---|---|---|---|
| `/` | Home: today's or classic picks, entry points | public | view |
| `/drink/:id` | One recipe from TheCocktailDB | public | view |
| `/bar` | My bar (IndexedDB) | public | view |
| `/snap` | Photo → ingredients or dish | signed in (to call vision) | view |
| `/favourites` | Device favourites, week and month (D8 #3) | public | view |
| `/how-it-works` | How scoring and photos work | public | view |
| `/resources` | Outbound links (D5), including the `/guide/` link (D8 #11) | public | view |
| `/settings` | Install help, account, privacy, about | public | view |
| `/console` | Agent Console | `super_admin` | `mountConsole` |
| `/auth/callback` | OAuth / PKCE return | public | `mountAuth` |
| `/auth/confirm` | Email confirmation | public | `mountAuth` |
| `/auth/reset` | Set a new password | public | `mountAuth` |

"Needs" is a UI hint: it decides what the page asks for. The server enforces access on every endpoint. Every route except `/` has a `public/_redirects` line `<from> /index.html 200`. `/drink/:id` uses `/drink/*`. Nothing rewrites `/api/*`. The tab bar is Kit's and Wren's call; this ADR only fixes the paths.

### 2. Endpoints (`src/shared/contracts/endpoints.ts` → `ENDPOINTS`)

| Method and path | Function | Who | Kind | Rate rule | Cache |
|---|---|---|---|---|---|
| GET `/api/drinks/picks` | `drinks` | public | sync | rule 2 | public |
| GET `/api/drinks/lookup?id=` | `drinks` | public | sync | rule 2 | public |
| GET `/api/drinks/candidates?i=&i=` | `drinks` | public | sync | rule 2 | public |
| POST `/api/vision` | `vision` | signed in | sync | rule 1 | no-store |
| GET `/api/console/agents` | `console-agents` | super_admin | sync | none | no-store |
| POST `/api/console/chat` | `console-chat` | super_admin + request checks | stream ≤ 60 s | none | no-store |
| POST `/api/console/jobs` | `console-jobs` | super_admin + request checks | sync (202) | none | no-store |
| GET `/api/console/jobs/:id?after=` | `console-jobs` | super_admin | sync | none | no-store |
| (internal) `agent-run-background` | `agent-run-background` | forwarded super_admin token + internal header | background 15 min | none | none |
| GET `/api/console/proposals[/:id]` | `console-proposals` | super_admin | sync | none | no-store |
| POST `/api/console/proposals/:id/approve` | `console-proposals` | super_admin + request checks + sign-in ≤ 5 min | sync | none | no-store |
| POST `/api/console/proposals/:id/reject` | `console-proposals` | super_admin + request checks | sync | none | no-store |

**All drinks routes live in one function (`drinks.mts`, `config.path: "/api/drinks/*"`, one `rateLimit`).** This matters because each function's `rateLimit` counts as a rule. Three drinks functions would need three rules, and the Free plan allows two in total.

Under D8 #4, `drinks` doesn't call `authorize()`: it's public, read-only, cached and rate-limited. Every other function calls `authorize()` first. "Request checks" means `Sec-Fetch-Site: same-origin` (when sent), `Origin` equal to the site, and `x-pb-console: 1`. Console routes have no rule left, so Blobs counters limit them.

Candidates is a GET with a sorted, lower-cased ingredient list (`candidatesSearch()`). The same bar gives the same URL, so the CDN, Blobs and the service worker all get cache hits. Scoring and reasons stay in the browser (`src/lib/match.ts`, `src/lib/reasons.ts`, Lou). The function only returns full recipes.

### 3. Contracts (`src/shared/contracts/`)

| File | What it holds |
|---|---|
| `common.ts` | `version: 1`, `SafeId`, `DrinkId`, `Day`, `Timestamp`, `dayOf()` |
| `errors.ts` | `ApiError`, `ERROR_STATUS` (code → HTTP status), `errorBody()`, `readApiError()` |
| `drinks.ts` | `Recipe`, `PicksResponse`, `LookupQuery`/`LookupResponse`, `CandidatesQuery`/`CandidatesResponse`, `normaliseIngredients()`, `candidatesSearch()`, `candidatesQueryFrom()`, `toDrinkRecord()` (adapter to Lou's flat record) |
| `vision.ts` | `VisionRequest` (`mode: "bar" \| "food"`, base64 image ≤ 4 M chars), `VisionResponse` (`items[]`, `dish \| null`) |
| `console.ts` | `AgentsResponse`, `ChatRequest`, `ChatEvent` plus `sseFrame()`/`parseSseFrame()`, `JobRequest`/`JobCreated`/`JobResponse`, `ProposalsResponse`/`ProposalResponse`, `DecisionRequest`/`DecisionResponse`, `CONSOLE_HEADER` |
| `endpoints.ts`, `routes.ts` | The two registries above, used by the build-time checks |
| `blobs.ts` | Store names and key builders |
| `mount.ts` | `Mount`, `ConsoleModule`, `AuthModule` types |
| `allowlist-vectors.ts` | Paths the console allow-list must deny or allow (D8 #10) |

These rules apply to every contract:

* **Responses carry `version: 1`.** A breaking change gets a new path (`/api/v2/...`) and a new schema. We don't change a shape in place. Adding an optional field is not a breaking change.
* **Request bodies and queries are `.strict()`**, so unknown keys are a 400. Response objects strip unknown keys, so a drifted upstream field never reaches the UI.
* **The function validates its request.** It also parses its own response with the same schema before sending it. The browser validates the response with `safeParse` and shows its "try again" state on drift.
* **Data comes only from TheCocktailDB.** A `Recipe` holds upstream fields only (a null measure stays null), image URLs must be on `www.thecocktaildb.com`, and `source` links back to the drink there. No contract has a popularity, count or rating field.
* **No model names or IDs appear in any contract.** `AgentSummary` has no `model` field. The model is chosen server-side from Theo's allow-list map.
* **Chat streams SSE frames** of `data: <json>\n\n`. The first event is `start` with `version: 1`, then `text`, `tool`, `proposal`, `continue` (stopped near 60 s, so send again) and `done` or `error`.

### 4. Errors
Every error is `{ "error": { "code", "message" } }` with the status from `ERROR_STATUS`. The codes are the auth codes from `supabase-jwt-in-functions`, plus `bad_request`, `not_found`, `method_not_allowed`, `conflict`, `already_decided`, `payload_too_large`, `unsupported_media_type`, `photo_unreadable` (refusal or nothing found), `path_denied`, `content_flagged`, `rate_limited`, `csrf_failed`, `budget_exceeded`, `upstream_unavailable`, `upstream_timeout` and `internal`.

The parsing schema accepts any snake_case code, so an old client still reads a code we add later. Messages are short and generic. They never contain upstream bodies, tokens or env values.

Functions also set `content-type`, `cache-control` and `x-content-type-options: nosniff` themselves, because `_headers` don't apply to function responses.

### 5. Blobs stores (`blobs.ts`)

| Store | Keys | Consistency |
|---|---|---|
| `cocktaildb` | `lookup:<id>`, `filter:i:<name>`, `picks:<day>` | eventual |
| `jobs` | `<jobId>` | strong |
| `proposals` | `<proposalId>` (with audit trail: who, when, commit SHA) | strong |
| `budgets` | `claude-tokens:<day>`, `vision-calls:<day>`, `console-calls:<day>` | strong |

`budgets` replaces the `ratelimit` store sketched in `03-architecture-netlify.md` §5. Netlify's rules do per-IP rate limiting, so Blobs only holds daily totals. Blobs never holds photos, tokens, accounts or favourites. If Vera wants per-user vision counters, the key must not be a raw email. Using `sub` is acceptable, but it's her call **(inference)**.

### 6. Mount interfaces (`mount.ts`)
`main.ts` loads the console and auth screens lazily, as their own chunks, and calls:

```ts
type Mount = (el: HTMLElement) => void | Unmount | Promise<void | Unmount>;
// mountConsole(el) on /console; mountAuth(el) on /auth/callback, /auth/confirm, /auth/reset
```

`el` is the empty `<main>` content. The module reads `location` if it needs the path, renders, and focuses its `<h1>`. It returns an `Unmount` that removes listeners and aborts fetches and streams. `main.ts` calls that when the route changes. The export names are fixed. File locations are the owners' choice, but the console module must sit under `src/pages/console/`, which is write-denied to agents (D8 #10).

### 7. Build-time checks (for Ruben and Pip to implement in `tests/unit/` or `scripts/`, run by `npm run build`)

1. **Routes ↔ `_redirects`:** `parseRedirects(public/_redirects)` equals `expectedRedirectLines()`, with the same set of lines. No line's `from` starts with `/api`. `src/lib/routes.ts` matches every `APP_ROUTES[].example` to a route other than not-found.
2. **Functions ↔ registry:** every `netlify/functions/*.mts` (other than `_shared/`) appears in `ENDPOINTS[].fn`, and the reverse. The set of functions whose source contains `rateLimit` equals `rateLimitedFunctions()` (`drinks`, `vision`, so ≤ 2). Every function in `guardedFunctions()` calls `authorize(` before anything else.
3. **Allow-list ↔ D8 #10:** a test imports the console's write-path check (Theo's pure function) and asserts that it denies every `WRITE_MUST_DENY` path and allows every `WRITE_MUST_ALLOW` path. The vectors live in `src/shared/`, which is write-denied, so an agent can't weaken the test it must pass.
4. **No model IDs outside the map:** grep `src/`, `netlify/` (except `netlify/functions/_shared/models.ts`), `public/` and `dist/` for `claude-[a-z]+-\d`. Any hit fails.
5. **Service worker:** `sw/routing.ts` caches only GET `/api/drinks/*` (network-first). It never caches `/api/vision`, `/api/console/*` or `/auth/*`. This extends the existing `sw-routing.test.ts`.

## Consequences
* **Positive:**
  * One registry answers "who may call this, and is it rate-limited?".
  * The build fails if routes, functions, rules or the allow-list drift from the decisions.
  * The drinks endpoints are cacheable and work for people who never sign in.
  * The console code never loads for anyone else.
  * Old installed PWAs keep working until we ship `/api/v2`.
* **Negative:**
  * `drinks.mts` routes internally on the path, a small router of its own. That's the price of a single rate-limit rule.
  * Public drinks endpoints rely only on the rate-limit rule and the Blobs cache to protect TheCocktailDB's quota.
  * Proposal detail responses can reach about 4 MB (10 files × 200 KB × 2 for the base), which is still under 6 MB.
* **Neutral:**
  * `docs/03-architecture-netlify.md` §5 (store names) and `src/lib/routes.ts` need small follow-ups.
  * `public/_redirects` needs eight more lines.
  * The `docs/README.md` index needs this ADR.

## Alignment notes for the review round

| Owner | Please check |
|---|---|
| Felix | `drinks.mts` maps upstream records to `Recipe` (as in your `toRecipe` example, plus `category` and `iba`) and serves picks, lookup and candidates. `vision.mts` returns `VisionResponse`, with names lower-cased TheCocktailDB names. |
| Theo | The console shapes, `sseFrame`, the job `after` cursor, the proposal `baseContent` for the diff, and a pure write-path check for check 3. |
| Juno | `mountAuth`, plus the auth error codes in `ERROR_STATUS`. |
| Lou | `toDrinkRecord()` feeds `match.ts` and `reasons.ts` unchanged. Classic picks come back as `PicksResponse.kind = "classic"`. |
| Kit | `APP_ROUTES` paths, `Mount` and `Unmount`, and `readApiError()` for error states. |
