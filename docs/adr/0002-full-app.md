# ADR 0002: Routes, endpoints and contracts for the full app

## Status
Proposed (2026-11-28), **amended 2026-11-29** after the Wave 2 reviews, by `software-architect` (Ines). It applies the lead's decisions D1–D8, including D8's "Follow-up choices made during the Wave 2 reviews", and is binding on the shapes in `src/shared/contracts/`. It becomes Accepted when `security-expert` (Vera) and `netlify-engineer` (Ruben) have reviewed this amendment and Felix, Theo and Juno have coded against it in Round B.

What the amendment changed, in short: two more app routes (`/results`, `/console/*`); no background jobs; the agent card and chat event shapes; chat history limits; Approve idempotency; the final error codes; the `budgets` store keys and the 70 % vision cap; `mountAuthPage`; guard names; and a sandboxed test-run prototype before Approve goes live (§8).

## Context
In Wave 2, several experts write modules at the same time: drinks and vision functions (Felix), the Agent Console (Theo), sign-in (Juno), scoring and reasons (Lou), and screens (Kit). They need one agreed list of routes, endpoints and JSON shapes, or they drift apart.

The constraints, all already decided:

* **D1:** a static front end, Netlify Functions and Netlify Blobs. No servers of our own. Since D7, Supabase is the only other service.
* **D3, D8 #5:** the Free plan allows two rate-limit rules: `/api/vision` and `/api/drinks/*` (decided).
* **D8 #4:** the drinks endpoints are public, `/api/vision` needs a signed-in user, and the console needs `super_admin`.
* **D8 #1–3:** daily picks are "popular" only with a Premium key, otherwise "Classic picks". We never show popularity numbers. Favourites stay on the device.
* **D8 follow-ups:** console URLs `/console`, `/console/agents/:id`, `/console/proposals/:id`; no background jobs in v1; chat `max_tokens` 8,000, history ≤ 40 messages / 32 KB each / 160 KB total; budget store `budgets`, fail closed, vision ≤ 70 %; unknown model alias is refused; a sandboxed test run is prototyped before Approve is switched on in production.
* **Netlify limits:** 60 s for sync and streaming functions, 6 MB buffered payloads. `_headers` don't apply to function responses.

An installed PWA can run old code for days, so contracts must be versioned.

## Decision

### 1. App routes (`src/shared/contracts/routes.ts` → `APP_ROUTES`)

| Route | Screen | Needs | Mount |
|---|---|---|---|
| `/` | Home: today's or classic picks, entry points | public | view |
| `/drink/:id` | One recipe from TheCocktailDB | public | view |
| `/bar` | My bar (IndexedDB) | public | view |
| `/results` | Drinks for My bar or the current Snap (`docs/design/app-flows.md`) | public | view |
| `/snap` | Photo → ingredients or dish | signed in (to call vision) | view |
| `/favourites` | Device favourites, week and month (D8 #3) | public | view |
| `/how-it-works` | How scoring and photos work | public | view |
| `/resources` | Outbound links (D5), including the `/guide/` link (D8 #11) | public | view |
| `/settings` | Install help, account, privacy, about | public | view |
| `/console` | Agent Console: the "Agents" list | `super_admin` | `mountConsole` |
| `/console/agents/:id` | Chat with one agent | `super_admin` | `mountConsole` |
| `/console/proposals/:id` | One proposal and its diff | `super_admin` | `mountConsole` |
| `/auth/callback` | OAuth / PKCE return | public | `mountAuthPage` |
| `/auth/confirm` | Email confirmation | public | `mountAuthPage` |
| `/auth/reset` | Set a new password | public | `mountAuthPage` |

"Needs" is a UI hint: it decides what the page asks for. The server enforces access on every endpoint. Every route except `/` has a `public/_redirects` line `<from> /index.html 200`; `/drink/:id` uses `/drink/*`, and both console sub-pages share `/console/*` (bare `/console` keeps its own line). Nothing rewrites `/api/*`. There is no `/agents` route.

### 2. Endpoints (`src/shared/contracts/endpoints.ts` → `ENDPOINTS`)

| Method and path | Function | Guard (first awaited call) | Kind | Rate rule | Cache |
|---|---|---|---|---|---|
| GET `/api/drinks/picks` | `drinks` | none (public) | sync | rule 2 | public |
| GET `/api/drinks/lookup?id=` | `drinks` | none (public) | sync | rule 2 | public |
| GET `/api/drinks/candidates?i=&i=` | `drinks` | none (public) | sync | rule 2 | public |
| POST `/api/vision` | `vision` | `requireUser` | sync | rule 1 | no-store |
| GET `/api/console/agents` | `console-agents` | `requireSuperAdmin` | sync | none | no-store |
| POST `/api/console/chat` | `console-chat` | `requireConsoleWrite` | stream ≤ 60 s | none | no-store |
| GET `/api/console/proposals[/:id]` | `console-proposals` | `requireSuperAdmin` | sync | none | no-store |
| POST `/api/console/proposals/:id/approve` | `console-proposals` | `requireRecentSuperAdmin` | sync | none | no-store |
| POST `/api/console/proposals/:id/reject` | `console-proposals` | `requireConsoleWrite` | sync | none | no-store |

**All drinks routes live in one function** (`drinks.mts`, `config.path: "/api/drinks/*"`, one `rateLimit`). Each function's `rateLimit` counts as a rule, and the Free plan allows two in total.

**No background jobs in v1** (D8 follow-up). There is no `console-jobs`, no `agent-run-background`, no `jobs` store and no `INTERNAL_JOB_SECRET`. Long console work is a streamed chat that sends `continue` near the 60 s limit; the browser sends the history again to go on. We revisit jobs in v1.1 with a new ADR.

Candidates is a GET with a sorted, lower-cased ingredient list (`candidatesSearch()`), so the same bar gives the same URL and the CDN, Blobs and the service worker all get cache hits. Scoring and reasons stay in the browser (`src/lib/match.ts`, `src/lib/reasons.ts`, Lou).

### 3. Contracts (`src/shared/contracts/`)

| File | What it holds |
|---|---|
| `common.ts` | `version: 1`, `SafeId`, `DrinkId`, `Day`, `Timestamp`, `dayOf()` |
| `errors.ts` | `ApiError` (with optional `flags`), `ERROR_STATUS`, `ERROR_CODES`, `AUTH_ERROR_CODES`, `AuthErrorCode`, `RETRY_AFTER_CODES`, `ErrorFlags`, `errorBody()`, `readApiError()` |
| `drinks.ts` | `Recipe` (with `tags`), `RecipeInput`, `PicksResponse`, `LookupQuery`/`LookupResponse`, `CandidatesQuery`/`CandidatesResponse`, `normaliseIngredients()`, `candidatesSearch()`, `candidatesQueryFrom()`, `tagsFrom()`, `toDrinkRecord()` |
| `vision.ts` | `VisionRequest` (`mode: "bar" \| "food"`, base64 image ≤ 4 M chars), `VisionResponse` |
| `console.ts` | `AgentCard`, `AgentsResponse`, `ModelAlias`, `MODEL_ALIASES`, `AgentColor`, `MODEL_ID_PATTERN`, `ChatMessage`, `ChatRequest`, `parseChatRequest()`, `utf8Bytes()`, chat limits, `ChatEvent`, `sseFrame()`/`parseSseFrame()`, `ProposalId`, `ProposalSummary`/`ProposalsResponse`, `ProposalFile`/`ProposalDetail`/`ProposalResponse`, `DecisionRequest`/`DecisionResponse`, `CommitSha`, `CommitUrl`, `CONSOLE_HEADER` |
| `endpoints.ts`, `routes.ts` | The two registries above (`ENDPOINTS`, `GUARD_NAMES`, `guardsFor()`, `APP_ROUTES`), used by the build-time checks |
| `blobs.ts` | `BLOB_STORES`, `blobKeys`, `VISION_BUDGET_SHARE`, `ConsoleCounterKind` |
| `mount.ts` | `Mount`, `Unmount`, `ConsoleModule`, `AuthModule` |
| `allowlist-vectors.ts` | Paths the console allow-list must deny or allow (D8 #10) |

Rules for every contract:

* **Responses carry `version: 1`.** A breaking change gets a new path (`/api/v2/...`) and a new schema. Adding an optional field is not breaking.
* **Request bodies and queries are `.strict()`**, so unknown keys are a 400. Response objects strip unknown keys.
* **The function validates its request and parses its own response** with the same schema before sending it. The browser validates responses with `safeParse` and shows its "try again" state on drift.
* **Data comes only from TheCocktailDB.** A `Recipe` holds upstream fields only (a null measure stays null). `image` must start with `https://www.thecocktaildb.com/images/`. `tags` is upstream `strTags` split on commas (≤ 20, each ≤ 40, default `[]`), and `toDrinkRecord()` passes it back as `strTags`, so a drink tagged `IBA` without `strIBA` keeps its IBA bonus. No contract has a popularity, count or rating field. `PicksResponse.kind` is `"popular"` or `"classic"` and `day` is `dayOf(now)` in UTC.
* **No model IDs in any contract, and no request accepts a model.** IDs live only in `netlify/functions/_shared/models.ts`. `AgentCard` carries `modelAlias` (an enum: `opus`, `sonnet`, `haiku`, `fable`) and `modelLabel`, a display label that the schema refuses if it looks like an ID. An unknown alias is refused, never silently replaced.

**`AgentCard`** (GET `/api/console/agents`): `id`, `firstName`, `role`, `modelAlias`, `modelLabel`, `color` (one of eight names, or null), `personality`, `skills`, `knowledgeFiles` (paths under `knowledge/` only, never contents). No system prompt, skill text or knowledge text.

**Chat** (POST `/api/console/chat`): `{ agent, messages }`. Messages are text only (`content` is a string), roles alternate starting and ending with `user`. Limits: ≤ 40 messages, each ≤ 32 KB and all together ≤ 160 KB, counted in UTF-8 bytes. Over a limit → 400 `history_too_long` (the browser trims oldest first); any other problem → 400 `bad_request`. `parseChatRequest()` makes that split. The response is SSE, one `data: <json>\n\n` frame per event:

| Event | Fields | When |
|---|---|---|
| `start` | `version: 1` | always first |
| `text` | `text` | streamed reply text |
| `tool` | `name`, `status` (`running` \| `done` \| `error`), `label` | tool progress line, e.g. "Reading src/lib/match.ts" |
| `proposal` | `proposalId` | `propose_change` stored a pending proposal |
| `continue` | — | stopped near 60 s; send the history again |
| `done` | — | finished |
| `error` | `error: { code, message }` | finished with an error (e.g. `refusal`, `max_tokens`, `context_full`, `budget_exceeded`, `upstream_busy`) |

After `start`, any number of `text`, `tool` and `proposal` events, then exactly one of `continue`, `done` or `error`.

**Proposals.** Ids are `SafeId`s using `-` and `_`, never `:` (e.g. `p-20261128-7f3c9a`). `summary` ≤ 500 characters. In a response, a `delete` file has `content: null` (and a `create` has `baseContent: null`); the **stored** Blobs record omits `content` for deletes, so no empty body can ever be committed by mistake.

**Approve is idempotent:**

| Situation | Answer |
|---|---|
| Commits now, or was **already committed** | 200 `committed` with the **same** `commitSha` (no second commit) |
| Last sign-in older than 5 minutes | 401 `reauth_required` |
| Status is `approving` (another Approve is running) | 409 `approve_in_progress` |
| `main` moved under a touched file | 409 `conflict` (status becomes `conflict`) |
| Proposal was rejected | 409 `already_decided` |
| Approve-time allow-list or content recheck fails | 422 `path_denied` or `content_flagged`, reasons in `error.flags` |

Reject returns 200 `rejected` (also when already rejected) and 409 `already_decided` when the proposal is committed or approving.

### 4. Errors
Every error is `{ "error": { "code", "message" } }` with the status from `ERROR_STATUS`; `path_denied` and `content_flagged` add `flags: string[]` (≤ 20). The final code list:

| Status | Codes |
|---|---|
| 400 | `bad_request`, `history_too_long` |
| 401 | `missing_token`, `invalid_token`, `token_expired`, `reauth_required` |
| 403 | `forbidden`, `no_profile`, `mfa_required`, `csrf_failed` |
| 404, 405 | `not_found`, `method_not_allowed` |
| 409 | `conflict`, `already_decided`, `approve_in_progress` |
| 413, 415 | `payload_too_large`, `context_full`; `unsupported_media_type` |
| 422 | `photo_unreadable`, `path_denied`, `content_flagged`, `refusal`, `max_tokens` |
| 429 | `rate_limited`, `budget_exceeded` (both with `Retry-After`) |
| 500, 502 | `internal`; `upstream_unavailable` |
| 503 | `auth_unavailable`, `auth_not_configured`, `budget_not_configured`, `upstream_busy` (with `Retry-After`) |
| 504 | `upstream_timeout` |

`AUTH_ERROR_CODES` (the guard's codes, including `csrf_failed` from `checkConsoleRequest`) is exported from `errors.ts`; the guard in `netlify/functions/_shared/auth.ts` imports it, and a parity test checks its statuses against `ERROR_STATUS`. Functions map internal error names (e.g. a GitHub or SDK error class) to these codes at the boundary and never send other codes.

The parsing schema accepts any snake_case code, so an old client still reads a code we add later. Messages are short and generic: never upstream bodies, tokens or env values. Functions set `content-type`, `cache-control` and `x-content-type-options: nosniff` themselves.

### 5. Blobs stores and budgets (`blobs.ts`)

| Store | Keys | Consistency |
|---|---|---|
| `cocktaildb` | `lookup:<id>`, `filter:i:<name>`, `picks:<kind>:<day>` | eventual |
| `proposals` | `<proposalId>` (files, base blob SHAs, status, flags, audit trail: who, when, commit SHA) | strong |
| `budgets` | `claude-tokens:<day>`, `vision-tokens:<day>`, `vision-calls:<sub>:<day>`, `console:<messages\|proposals>:<sub>:<day>` | strong |

Budget and proposal code builds keys only with `blobKeys`, which validates `<day>` and requires `<sub>` to be a UUID (the Supabase user id, never an email). Blobs never holds photos, tokens, emails, accounts or favourites.

**Budget rules (D8 follow-up):** `DAILY_TOKEN_BUDGET` is required. Missing, invalid, or a budgets read that fails → 503 `budget_not_configured` (fail closed, no Claude call). Before each Claude call, check `claude-tokens` against the budget; for vision also check `vision-tokens` against `VISION_BUDGET_SHARE` (0.7) × budget, so public photo traffic can't starve the console. Used up → 429 `budget_exceeded` with `Retry-After` = seconds to 00:00 UTC. Per-user daily counters (`vision-calls`, `console:messages`, `console:proposals`) cap one account; their limits are Vera's and Juno's call.

### 6. Mount interfaces (`mount.ts`)
`main.ts` loads the console and the auth landing pages lazily, as their own chunks:

```ts
type Unmount = () => void;
type Mount = (el: HTMLElement) => Unmount | Promise<Unmount>;
interface ConsoleModule { mountConsole: Mount }   // /console, /console/agents/:id, /console/proposals/:id
interface AuthModule { mountAuthPage: Mount }     // /auth/callback, /auth/confirm, /auth/reset
```

`el` is the empty `<main>` content. The module reads `location` for the path, renders, focuses its `<h1>` and returns an `Unmount` that removes listeners and aborts fetches and streams. The sign-in **sheet** stays `mountAuth` in `src/auth` with its own options; it is a component, not a `Mount`. The console module sits under `src/pages/console/`, which is write-denied to agents (D8 #10).

### 7. Build-time checks (Ruben and Pip implement them; `npm run build` runs them)

1. **Routes ↔ `_redirects`:** the set of lines in `public/_redirects` equals `expectedRedirectLines()` (in `tests/unit/contracts.test.ts`). No `from` starts with `/api`. `src/lib/routes.ts` matches every `APP_ROUTES[].example` to a route other than not-found.
2. **Functions ↔ registry, guards first:** every `netlify/functions/*.mts` appears in `ENDPOINTS[].fn` and the reverse; there is no background function. The set of functions whose source contains `rateLimit` equals `rateLimitedFunctions()` (`drinks`, `vision`). In every function in `guardedFunctions()`, the **first awaited call** in each handler path is one of `guardsFor(fn)`: `requireUser`, `requireSuperAdmin`, `requireConsoleWrite` or `requireRecentSuperAdmin` (`GUARD_NAMES`). Nothing (no body read, no Blobs or Claude call) comes before it.
3. **Allow-list ↔ D8 #10:** a test runs Theo's pure write-path check on every `WRITE_MUST_DENY` and `WRITE_MUST_ALLOW` vector. The vectors live in `src/shared/`, which is write-denied, so an agent can't weaken the test it must pass.
4. **No model IDs outside the map:** grep `src/`, `netlify/` (except `netlify/functions/_shared/models.ts`), `public/` and `dist/` for `claude-[a-z]+-\d`. Any hit fails.
5. **Service worker:** `sw/routing.ts` caches only GET `/api/drinks/*` (network-first). It never caches `/api/vision`, `/api/console/*` or `/auth/*`.
6. **Tree clean after the build:** a final step fails if any tracked file changed during the build (agent-written tests run in the build). Function code gets its own typecheck (`tsconfig.node.json`).

### 8. Sandboxed build-time tests: prototype before Approve goes live
> **Done, pending `security-expert` sign-off (2026-11-29).** Option 1 worked. The built and measured design is recorded in [ADR 0003](0003-sandboxed-build-tests.md), and the operating notes are in [`../runbooks/build-sandbox.md`](../runbooks/build-sandbox.md). It differs from the sketch below in three ways: reads are open (`--allow-fs-read=*`), `--allow-child-process` and `--allow-addons` are needed (forks pool, native bundler), and the config loader is `native`. `CONSOLE_APPROVE_ENABLED` stays unset until Vera signs off ADR 0003. The original text is kept below for history.

Agent-written tests run inside `npm run build`, and regex content flags are tripwires, not a sandbox (threat model C6, R2). Check 7.6 catches a test that changes files, but not one that reads something or calls out during the build. So, **as a prototype task before Approve is switched on in production**, we run Vitest sandboxed (Vera's R2 layer 2), trying in this order:

1. **Node's permission model** for the Vitest process: `--permission` with `--allow-fs-read` limited to the repo and `node_modules`, `--allow-fs-write` limited to a temp dir and the coverage/report dirs, and no `--allow-child-process` or `--allow-worker` unless Vitest needs them (then a single `forks` pool, measured). Owner: `netlify-engineer` with `qa-engineer`; review: `security-expert`. **(inference: whether Vitest runs under these flags is what the prototype must show.)**
2. If that doesn't work, a **throwaway copy**: copy the tracked tree to a temp dir, run the tests there with an empty environment (no Builds-scope secrets), and discard the copy. Only then build `dist/` from the untouched checkout.

The result is a short note and, if it works, a build-script change approved by the lead. Until it lands, Approve stays off in production (D4 still commits to `main` once it is on).

## Consequences
* **Positive:**
  * One registry answers "who may call this, which guard runs first, and is it rate-limited?".
  * The build fails if routes, functions, guards, rules or the allow-list drift from the decisions.
  * The drinks endpoints are cacheable and work for people who never sign in.
  * No background functions means no internal secret, no retry idempotency puzzle and one fewer attack surface in v1.
  * Budgets fail closed and the console always keeps 30 % of the daily budget.
  * Approve is safe to retry: a double-click or a dropped response never makes a second commit.
* **Negative:**
  * `drinks.mts` routes internally on the path, a small router of its own. That's the price of one rate-limit rule.
  * Long agent tasks need the person to press "Continue"; there is no unattended job in v1.
  * Public drinks endpoints rely on the rate-limit rule and the Blobs cache to protect TheCocktailDB's quota.
  * Proposal detail responses can reach about 4 MB (10 files × 200 KB × 2 for the base), still under 6 MB.
  * Approve can't go live in production until the sandbox (§8, now [ADR 0003](0003-sandboxed-build-tests.md)) is signed off by `security-expert`.
* **Neutral:**
  * `public/_redirects` already has the `/results` and `/console/*` lines; the contract test reads it.
  * `docs/03-architecture-netlify.md` §5 now lists the three v1 stores.

## Alignment notes for Round B

| Owner | Please use |
|---|---|
| Felix | `Recipe` / `RecipeInput` with `tags` via `tagsFrom(strTags)`; image URLs on `/images/` only; `PicksResponse` (`kind`, `day = dayOf(now)`); `blobKeys.lookup/filterByIngredient/picks(kind, day)`; `VisionResponse`; vision budget via `blobKeys.claudeTokens/visionTokens/visionCalls` and `VISION_BUDGET_SHARE`; `requireUser` first. |
| Theo | `AgentCard`/`AgentsResponse`, `ModelAlias`; `parseChatRequest()` (400 `history_too_long` vs `bad_request`); `ChatEvent` + `sseFrame()`; `ProposalId`, `ProposalFile` (stored deletes omit `content`), `DecisionResponse` and the Approve table in §3; `blobKeys.proposal/consoleCount`; `errorBody(code, message, flags)`; no jobs. |
| Juno | Import `AUTH_ERROR_CODES` and `AuthErrorCode` from `errors.ts` and re-export `AUTH_ERROR_CODES` from `_shared/auth.ts` (the parity test then checks every code); add `requireConsoleWrite`; `mountAuthPage` returns an `Unmount`. |
| Lou | `toDrinkRecord()` now also gives `strTags`. |
| Kit | `APP_ROUTES` (15 routes), `Mount`/`Unmount`, `readApiError()` (with `flags`). |
