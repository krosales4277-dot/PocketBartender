# Threat model v1: Pocket Bartender (full app)

> Owner: `security-expert` (Vera). Written 2026-11-28 for Wave 2 of the full build; updated 2026-11-29 for the
> D8 "Follow-up choices made during the Wave 2 reviews" (no background jobs, `budgets` store, chat caps, fail-closed
> budget, 70 % vision cap, `GITHUB_API_URL` gating, wider allow-list). Human-only file: the Agent
> Console can't edit `docs/security/**` (see §6). **(inference)** marks our own design reasoning; everything else
> traces to `docs/decisions.md` (D1–D8), `docs/04-agent-console.md`, `docs/06-auth-and-roles.md` or a linked source.
> Where this file and `06-auth-and-roles.md` §3 disagree about `/api/drinks/*`, D8 #4 wins: drinks is public.

## 1. In one paragraph

The riskiest path in the app is **AI-proposed code → one Approve → `main` → production** (D4). Four controls stop
it from being abused. Only a `super_admin` with a sign-in less than 5 minutes old can approve. The server
re-checks every path and file content against a default-deny allow-list (`netlify/functions/_shared/allowlist.ts`)
at both propose and approve. Agents can't touch functions, config, CI, auth, contracts, the service worker or
dependencies. The GitHub token can only write Contents on this one repo. The second-largest risk is **cost**.
`/api/vision` and console chat call Claude, so the server fixes model and `max_tokens`, rejects oversized history,
reserves budget before every call, and enforces two Netlify rate-limit rules plus a fail-closed `DAILY_TOKEN_BUDGET`.
There are no background jobs in v1 (D8 follow-ups). The third is **XSS**. The Supabase
session lives in `localStorage`, so any script injection is an account takeover; the strict CSP and the ban on raw
HTML are the control.

## 2. System and trust boundaries

```
             (untrusted)                      (our code, Netlify)                       (third parties)
 Browser / installed PWA ──HTTPS──▶  static files (dist/, _headers CSP)
   │  supabase-js (PKCE, localStorage) ─────────────────────────────────────────────▶ Supabase Auth + profiles (RLS)
   │                                                                                     ▲ JWKS, PostgREST (caller's token)
   ├─ GET  /api/drinks/*      public, rule 2 ─▶ drinks fn ── Blobs cache ──────────────▶ TheCocktailDB
   ├─ POST /api/vision        token, rule 1 ──▶ vision fn ── budget ───────────────────▶ Claude API
   └─ /api/console/*          token + super_admin ─▶ console fns ── Blobs (proposals, budgets)
                                                     │  └─ streamed chat (+ `continue` event) ──────────▶ Claude API
                                                     └─ Approve ─────────────────────────▶ GitHub API ─▶ main ─▶ Netlify build + deploy
```

Boundaries that matter: **browser → functions** (every input is hostile); **functions → Claude** (model output
is hostile data); **agent-proposed file → build** (tests run inside `npm run build`); **`main` → production**
(no human gate after Approve).

## 3. Assets

| # | Asset | Why it matters | Where it lives |
|---|---|---|---|
| A1 | `ANTHROPIC_API_KEY` and Claude spend | Money; abuse is billed to us | Netlify env, Functions scope, secret |
| A2 | `GITHUB_TOKEN` and the `main` branch | Write to `main` = deploy to production | Netlify env, Functions scope, secret |
| A3 | The `super_admin` session | Approve = production code change | Browser `localStorage` (supabase-js) |
| A4 | `profiles.role` | Decides who is `super_admin` | Supabase Postgres, RLS, owner-only writes |
| A5 | Production front end and service worker | Runs in every user's browser and holds their session | `dist/`, `sw.js` |
| A6 | Users' photos | Personal data | Memory only, never stored (privacy skill) |
| A7 | Account emails | Personal data | Supabase only |
| A8 | ~~`INTERNAL_JOB_SECRET`~~ | Not used in v1: no background jobs (D8 follow-ups) | — |
| A9 | TheCocktailDB quota and the Premium key | Paid upstream quota | Netlify env (`COCKTAILDB_API_KEY`), Blobs cache |
| A10 | Availability of the free app | Public screens must keep working | Netlify Free plan quotas (D3) |

## 4. Attackers

| Who | Can | Wants |
|---|---|---|
| Anonymous internet user | Call public routes, sign up free accounts, send any headers | Free Claude, scrape TheCocktailDB through us, break the app |
| Signed-in `user` | All of the above with a valid token | Become `super_admin`, reach the console, burn budget |
| Prompt-injecting content | Text in a photo, in a repo file an agent reads, in user-pasted chat text | Make an agent propose a backdoor, exfiltrate secrets |
| Malicious or careless agent output | Anything the model writes into a proposal | Same as above; the model is not trusted |
| XSS in our origin | Read `localStorage`, call our APIs as the user | Steal the lead's session, trigger Approve |
| Compromised dependency | Code in `node_modules` at build or in the bundle | Exfiltrate tokens, ship malware |

## 5. Threats and controls

Severity: **Critical** = production code or secrets compromised; **High** = account takeover, large spend or
privacy breach; **Medium** = bounded abuse or degraded service; **Low** = nuisance or information leak.
Sign-in and role threats T1–T12 are in `06-auth-and-roles.md` §13 and are not repeated here; this table adds the
rest of the app.

### 5.1 Agent Console (code-change path)

| ID | Threat | Sev. | Control (server-enforced unless marked) | Test |
|---|---|---|---|---|
| C1 | Agent proposes a change to functions, `netlify.toml`, `_headers`, CI, `.claude/`, deps or other human-only paths | Critical | `checkProposal` path allow-list at propose **and** approve; default deny; case-insensitive deny (§6) | `tests/unit/allowlist.test.ts`; function test that both entry points call it |
| C2 | Path tricks: `..`, `/abs`, `C:`, `\`, `%2e`, NUL, Unicode homoglyphs, bidi, case variants, >200 chars | Critical | `checkPath`: normalise, reject before matching, ASCII-only charset, case-insensitive deny | allow-list fuzz (`tests/unit/allowlist.test.ts`) |
| C3 | Agent writes a secret, or code that reads env or sends data to a new origin | High | `contentFlags`: secret patterns, `process.env`, `import.meta.env`, external `fetch`/`import`/`WebSocket`/`sendBeacon`/`<script src>` | unit tests |
| C4 | Agent code injects HTML (XSS → session theft, A3) | High | Content flag on `innerHTML`/`outerHTML`/`insertAdjacentHTML`/`document.write`; ESLint rule; CSP `script-src 'self'` | unit tests; E2E CSP |
| C5 | Agent adds a second service worker (from `public/*.js`, or by changing registration) that intercepts `/api/*` and the `Authorization` header | Critical | `public/**/*.js` and `src/sw-register.ts` and `sw/**` denied; content flag on `serviceWorker.register` / `importScripts` | unit tests |
| C6 | **Agent-written test runs at build time** (`npm run build` runs Vitest) and rewrites `netlify/functions/*` or config before functions are bundled | Critical | Test flags: fs writes (when fs is imported, or `fs.*` calls), `child_process`, `require`, `getBuiltinModule`, computed `import()`, `globalThis[…]`; tests may not import, mock or read human-only code; tests of human-only code and build guards are human-only. **Build guards (D8 follow-ups):** the final build step fails if any tracked file changed; functions get their own typecheck. **Gap:** regexes can be evaded; a sandboxed test run must be prototyped before Approve is switched on in production (R2) | unit tests; `tests/unit/tree-clean.test.ts` |
| C7 | Agent weakens tests to get a green build (`.skip`, `.only`, `todo`, deletion, empty test) | High | Test flags + `deletes_test` + "no assertions" flag; CLAUDE.md "never skip a test" | unit tests |
| C8 | Trojan Source (bidi characters) makes the diff read differently from what runs | High | Content flag on U+202A–202E, U+2066–2069; diff UI should also show them visibly (inference) | unit test |
| C9 | Prompt injection in a repo file or pasted text steers the agent | High | File contents only as `tool_result` data; agent tools are propose-only; allow-list + flags + human diff review | Theo's chat tests with an injected fixture |
| C10 | Change checked at propose time, then swapped before commit (TOCTOU) | Critical | Approve flips `pending → approving` with `onlyIfMatch`, then re-reads the **stored** record, re-runs `checkProposal` on it, and commits exactly those bytes | function test: mutate the blob between propose and approve |
| C11 | Commit creates a symlink or submodule pointing outside the allow-list | High | Tree entries always `mode: "100644"`, `type: "blob"`, `content` from the record; never `120000`/`160000`, never a client-supplied blob `sha` | function test on the tree payload |
| C12 | Double click or retry creates two commits; `main` moved under the proposal | Medium | Etag state machine; base blob SHA check → `conflict`; non-forced `PATCH refs` (422 → conflict) | concurrent-approve test |
| C13 | Cross-site request or clickjacking triggers Approve | High | Bearer header (not cookie), `Sec-Fetch-Site`, `Origin`, `x-pb-console: 1`, `frame-ancestors 'none'` | 06 §13 T6 tests |
| C14 | Stolen or XSS'd session approves | Critical | Sign-in ≤ 5 min (`amr`) for Approve (D8 #7); MFA recommended; role read per request so a demotion applies at once | 06 tests |
| C15 | Agent output asks the lead for more access ("add my token to netlify.toml") | Medium | Social control: treat as suspicious (skill `threat-modeling-and-web-security`); denied paths are human-only anyway | — |
| C16 | Model or `max_tokens` chosen by the browser → expensive model, huge outputs | High | Rule 13 (§7): chat 8,000 `max_tokens`, effort `low`; unknown model alias refused, never a silent fallback | function test: body `model`/`max_tokens` ignored; unknown alias → refused |
| C17 | Huge or forged chat history burns tokens or smuggles fake tool results | Medium | Rule 14 (§7): ≤ 40 messages, ≤ 32 KB each, ≤ 160 KB total, **rejected (400), never trimmed** by the server | function test: 41 messages / one 33 KB message / 161 KB total / a `tool_result` block → 400 |
| C18 | `read_file` leaks something sensitive or a large file | Low | Read allow-list (04 §7.4 `READ_ALLOW`), ≤ 1 MB; the repo holds no secrets (CI grep). D8 #9: same RW token for now | function test |
| C19 | GitHub token leaks via an error, log or response | Critical | Only commit SHA/URL returned; generic errors; never log headers; token never in the model context | grep function code; error tests |
| C20 | Token sent to an attacker host through a redirected API base URL (`GITHUB_API_URL`, `ANTHROPIC_BASE_URL`) | Critical | `GITHUB_API_URL` (test-only) honoured only under `netlify dev` **and** only for loopback hosts; otherwise `https://api.github.com` is fixed in code. The Anthropic SDK base URL is fixed in code (never read from env); `ANTHROPIC_BASE_URL` is never set on Netlify | function tests: production + `GITHUB_API_URL=https://evil.example` → ignored; dev + non-loopback → ignored |
| C21 | Agent code bypasses the one Supabase client: new `AuthClient`/`GoTrueClient`/`SupabaseClient`, imports `@supabase/*`, or reads `sb-<ref>-auth-token` from `localStorage` (session theft path) | High | Content flags (§6); `src/lib/supabase.ts` and `src/auth/**` human-only; CSP `connect-src` exact Supabase origin | unit tests |
| C22 | Agent edits docs that steer people and agents (runbooks, auth design, ADRs, security policy) | Medium | `docs/runbooks/**`, `docs/06-auth-and-roles.md`, `docs/adr/**`, `docs/security/**`, `docs/decisions.md` human-only | unit tests |
| C23 | A proposal id with `:` or other separators breaks Blobs keys, URLs or commit trailers | Low | Proposal ids are server-generated and use `-` only (`SafeId` in `src/shared/contracts/blobs.ts`); never derived from client text | contract test |

### 5.2 Public drinks (`/api/drinks/*`, public by D8 #4)

| ID | Threat | Sev. | Control | Test |
|---|---|---|---|---|
| P1 | Scraping or quota burn on TheCocktailDB through us | Medium | Netlify rule 2 (60/60 s per IP+domain); Blobs cache (summaries 24 h, recipes 7 days); the Premium key stays server-side | config test that the rule is present |
| P2 | Cache flooding: unique queries fill Blobs or poison entries | Medium | Zod-validate params (charset, length ≤ 64, known endpoints only); cache key = normalised validated input; cache only valid upstream JSON; short TTL for empty results (inference) | function test with junk params |
| P3 | Upstream data (recipe text) used as HTML → XSS | High | Render as text only; CSP; no `innerHTML` (ESLint + flags) | E2E with a `<img onerror>` fixture |
| P4 | Upstream error details or the key leak in responses | Medium | `{ error: { code, message } }` only; key never in URLs we return or log | function test |
| P5 | Invented recipe data | Medium (trust) | Recipes only from TheCocktailDB; Zod-validated response; never filled in by Claude | contract tests |

### 5.3 Vision (`/api/vision`, sign-in required by D8 #4)

| ID | Threat | Sev. | Control | Test |
|---|---|---|---|---|
| V1 | Spend abuse with many accounts or many requests | High | Valid token first (no paid call without one); rule 1 (10/60 s per IP+domain); per-user daily counter in Blobs keyed by `sub`; `DAILY_TOKEN_BUDGET`; fixed `max_tokens`; Anthropic workspace spend limit (D8 #13) | function tests: no token → 401 before any Claude call; over budget → 429 |
| V2 | Oversized or non-image payload | Medium | One image; JPEG/PNG/WebP by magic bytes; base64 ≤ ~1.5 MB after client resize; 413 otherwise | function test |
| V3 | Prompt injection in the photo ("ignore your instructions…") | Medium | No tools in the vision call; structured output validated by Zod; only canonical ingredient names kept | eval fixture with text in the photo |
| V4 | Photo retained or logged | High (privacy) | Memory only; never in Blobs, logs or analytics; no request-body logging | code review + log grep |
| V5 | `refusal` / `max_tokens` output treated as data | Low | Check `stop_reason` first; friendly message | function test |

### 5.4 Front end, PWA and build

| ID | Threat | Sev. | Control | Test |
|---|---|---|---|---|
| F1 | XSS steals the Supabase session from `localStorage` | High | CSP `script-src 'self'`, exact Supabase origin in `connect-src` (no wildcard), no raw HTML, no third-party scripts | `tests/unit/site-config.test.ts`, `csp.test.ts`, E2E |
| F2 | Service worker caches `/api/*`, auth responses or tokens | High | SW never intercepts `/api/*`, `/auth/*`, non-GET, cross-origin (`sw-routing.test.ts`); `sw/**` human-only | unit test |
| F3 | Secret in the bundle | Critical | Secrets only Functions-scoped; no `VITE_` secret; `check:secrets` greps `dist/` | CI |
| F4 | Malicious dependency | High | Lockfile, `npm ci`, `npm audit`, deps human-only (allow-list) | CI |
| F5 | Outbound article links leak the referrer or `window.opener` | Low | `rel="noopener noreferrer"`, `Referrer-Policy` (D5) | E2E |
| F6 | Clickjacking | Medium | `frame-ancestors 'none'` | E2E header check |

### 5.5 Background jobs (not applicable in v1)

D8 follow-ups: **no background jobs in v1.** There are no `console-jobs` / `agent-run-background` functions and no
`INTERNAL_JOB_SECRET`; console work is streamed chat with a `continue` event plus `propose_change`. B1–B6 are kept
for v1.1 and are **not applicable** now. Wave 3 check: no `background: true` function exists and no code reads
`INTERNAL_JOB_SECRET`.

| ID | Threat (v1.1 only) | Sev. | Control | Test |
|---|---|---|---|---|
| B1 | Anyone calls `/.netlify/functions/agent-run-background` (the URL is public) | High | Constant-time compare of `x-internal` with `INTERNAL_JOB_SECRET`, **and** `authorize()` on the forwarded token, `super_admin`, and `sub === job.requestedBy`; exit before any paid call | function test: missing/wrong secret, foreign `sub` |
| B2 | Netlify retries (after 1 and 2 min) duplicate Claude calls or proposals | Medium | Load job with strong consistency; run only from `queued`; `onlyIfMatch` state flips; proposals keyed `<jobId>-<n>` (`-`, never `:`) with `onlyIfNew` | invoke twice → one set of side effects |
| B3 | Runaway job (15 min of Opus-class tokens) | High | Per-job token cap and stop at ~13 min (`needs_continue`); `DAILY_TOKEN_BUDGET` checked before **each** model call in the loop; per-user daily job count | function test with mocked usage |
| B4 | Access token stored in Blobs | High | Never; only `requestedBy: sub`. Expired token on retry → job `error: reauth_required` | grep job records in tests |
| B5 | Job writes to GitHub | Critical | Background code has no commit path; it can only create proposals through `checkProposal` | code review |
| B6 | Task text over 256 KB, or task in the payload | Low | Payload is `{ jobId }` only; task text in Blobs | function test |

## 6. The path allow-list and content flags

Code: `netlify/functions/_shared/allowlist.ts`, exports `checkPath`, `checkProposal`, `contentFlags` (and
`denyReason`). Tests: `tests/unit/allowlist.test.ts`. Port of
`knowledge/security-expert/examples/03-path-allowlist-and-content-flags.ts` with D8 #10 added.

**Path checks, in order:** non-empty string ≤ 200 chars → no C0/C1 controls, DEL, `\` or `%` → not absolute
(`/`, `C:`) → ASCII `[A-Za-z0-9._-/]` only → `posix.normalize(p) === p`, no empty, `.` or `..` segment, no
trailing `/` → **deny-list (case-insensitive)** → **allow-list (case-sensitive)** → otherwise default deny.

| Allowed (case-sensitive) | Denied (case-insensitive, checked first) |
|---|---|
| `src/**` | `netlify/**`, `netlify.toml` (any depth), `.github/**`, `.claude/**`, `CLAUDE.md` (any depth) |
| `public/**` | `package.json`, lockfiles (npm, pnpm, yarn, bun), `node_modules`, `vite`/`vitest`/`playwright`/`eslint` config, `tsconfig*.json` (any depth) |
| `tests/**` | `.env*`, key files (`.pem`, `.key`, `.p12`, `.pfx`, `.jks`, `.keystore`), **any hidden file or folder** (`.git`, `.npmrc`, `.gitattributes`, `.well-known`, …) |
| `docs/**` | D8 #10: `src/shared/**`, `sw/**`, `src/pages/console/**`, `docs/decisions.md` |
| `index.html` | Brief: `src/auth/**`, `public/_headers`, `public/_redirects`; plus `public/sw.js` |
| | Security additions (accepted in the Wave 2 reviews): `src/lib/supabase.ts`, `src/sw-register.ts`, `public/**/*.js|mjs|cjs`, `docs/security/**` |
| | Wave 2 fix round: `docs/runbooks/**`, `docs/06-auth-and-roles.md`, `docs/adr/**`, `supabase/**`, `knowledge/**`, `scripts/**` |
| | Tests of human-only code: `tests/functions/**`, `tests/sql/**`, `tests/security/**`, `tests/guards/**`, and `tests/unit/{auth,github,claude,agents,model,budget,contracts,routes,cocktaildb,allowlist,site-config,secrets,csp,sw-routing,build-checks,tree-clean,check-}*.test.*` (prefix match). New build-guard tests go in `tests/guards/` |

**Proposal checks:** 1–10 files; no duplicate paths (ignoring case); action `create|update|delete`; content is a
string for create/update and absent **or `null`** for delete; ≤ 200 KB **UTF-8 bytes**; valid UTF-8 text (no lone
surrogates, no NUL or binary control characters); no content flags; no deleted test files (fixtures included);
summary ≤ 500 chars (the proposal contract) with no secrets.

**Content flags (reject):**

| Applies to | Flags |
|---|---|
| Every file and the summary (JSON, CSS, prose, manifests: **only** these) | `sk-ant-…`, `github_pat_…`, `gh[pousr]_…`, `sb_secret_…` (a suffix of only `X`/`x` is a doc placeholder and passes), `-----BEGIN … -----`, JWT-shaped strings (`eyJ….eyJ….`, e.g. a legacy service key), bidi control characters |
| Code files only: `.js .ts .jsx .tsx .mjs .cjs .mts .cts`, plus `.html`/`.svg` (they can hold scripts) | `/service[_-]?role/i`, `SUPABASE_SECRET`, `process.env`, `import.meta.env` (except Vite's `DEV`/`PROD`/`MODE`/`BASE_URL`/`SSR`), `eval(`, `new Function` / `Function("…")`, string timers, `fetch(` to **any** absolute origin (no TheCocktailDB exemption: the browser uses `/api/drinks/*`), `WebSocket` / `sendBeacon` / remote `EventSource`, remote `import`, external `<script src>`, raw HTML **writes** (`.innerHTML =`/`+=`, `["innerHTML"] =`, `innerHTML:`, `outerHTML`, `insertAdjacentHTML`, `setHTMLUnsafe`, `document.write`, `createContextualFragment`; reads are fine), `serviceWorker.register` / `importScripts`, `createClient(`, any `@supabase/` module specifier, `new AuthClient/GoTrueClient/SupabaseClient(`, `sb-…` / `-auth-token` storage keys, computed `import()` |
| Test code files (`tests/**` or `*.test.*` / `*.spec.*`, code extensions only) | `.skip/.only/.todo/.skipIf/.runIf/.fixme/.fails`, `xit`/`fdescribe`, `child_process` and process spawns, fs writes/deletes (bare calls only when the file imports `fs`/`node:fs`/`fs/promises`; `fs.rm(`-style member calls always), `require(`, `createRequire`, `getBuiltinModule`, `globalThis[…]`, `process.binding`; any string that resolves to `netlify/`, `scripts/`, `src/shared/`, `src/auth/`, `src/lib/supabase`, `src/sw-register`, `src/pages/console/`, `sw/` (import, `vi.mock`, `importActual`, `new URL(…)`); a test file with no `expect`/`assert`. Exemption: `fetch` to `https://example.(test|com|org)` and `http://localhost[:port]` |

These flags are tripwires, not a sandbox. A determined model can obfuscate past any regex. The final control is
the lead reading the diff, and C6 needs the build-time check in §11. Prose files get only the secret flags, so
docs can still explain "never use `service_role`". Kept on purpose after Theo's false-positive probe: `process.env`
in tests (use a pure function with an injected value instead) and JWT-shaped examples in docs (write `eyJ…`).

**Integration rules for `agent-console-engineer`:**
1. Call `checkProposal(record)` in `propose_change` before storing, and again in Approve on the record **re-read
   after** the `pending → approving` etag write. Commit only the bytes that were checked.
2. Any `ok: false` → refuse. Show `errors[].reason` to the agent (as a `tool_result` with `is_error: true`) and to
   the lead. Never offer "approve anyway".
3. Never decode, normalise or "fix" a path before calling `checkPath`. A rejected path stays rejected.
4. Tree entries: `mode: "100644"`, `type: "blob"`, `content` from the record; delete = `sha: null`.

## 7. Agent Console rules (the server-side rules)

The prompt text in `04-agent-console.md` §8 is advice to the model. These rules are code.

| # | Rule | Where |
|---|---|---|
| 1 | `authorize(req)` is the first line of every console function: Bearer only, JWKS (`ES256`/`RS256`), `iss`, `aud`, `exp`, `role` | `_shared/auth` |
| 2 | Role read from `profiles` per request; `/api/console/*` = `super_admin` only; unknown route = 403 | `_shared/auth` |
| 3 | State-changing console calls: `Sec-Fetch-Site` same-origin (when sent), `Origin` = site, `x-pb-console: 1`, else 403 | console functions |
| 4 | Approve: latest `amr` (`password`/`oauth`) ≤ 5 min, else 401 `reauth_required` (D8 #7) | console-proposals |
| 5 | Agents only propose; no tool writes to GitHub; only Approve commits | chat |
| 6 | Path allow-list (`checkProposal`) at propose **and** at approve | `_shared/allowlist.ts` |
| 7 | Content flags at propose and approve | `_shared/allowlist.ts` |
| 8 | ≤ 10 files, ≤ 200 KB each, UTF-8 text | `_shared/allowlist.ts` |
| 9 | Base blob SHA check → `conflict`; non-forced ref update; tree entries `100644` blobs only | console-proposals |
| 10 | Proposal state machine with `onlyIfMatch`; Approve is idempotent | console-proposals |
| 11 | `GITHUB_TOKEN`: fine-grained, this repo, Contents only, never sent to the model, the browser or logs. API base `https://api.github.com` fixed; `GITHUB_API_URL` honoured only under `netlify dev` and only for a loopback host (`localhost`, `127.0.0.1`, `::1`). Anthropic base URL fixed in code | env + `_shared/github`, `_shared/claude` |
| 12 | `read_file`: read allow-list, ≤ 1 MB, content returned as `tool_result` data | console-chat |
| **13** | **The server fixes the model and `max_tokens`.** The model comes from the agent's frontmatter through a server-side map of known IDs (04 §2); unknown → refuse. `max_tokens`, `effort`, `system`, `tools` and `tool_choice` are set by the server; any such field in the request body is ignored (or rejected with 400). Unknown model alias → refused, never a silent fallback. Server-side refusal fallback on. Caps: vision 1,024 (inference); **chat 8,000 per call, effort `low`** (D8 follow-ups) | vision, chat |
| **14** | **The server caps history.** Chat body = `{ agent, messages }` validated by Zod: **≤ 40 messages, ≤ 32 KB each, ≤ 160 KB total** (D8 follow-ups), roles alternate `user`/`assistant` and the last is `user`, **text blocks only** (no client-supplied `tool_use`, `tool_result`, `image`, `document` or `system`). Over a cap → **400 `history_too_long`; the server never trims** (the browser may trim oldest first and resend). Tool results exist only inside one server turn | console-chat |
| 15 | Budgets: **reserve before every paid call** (including each tool-loop step and each `continue`), fail closed, per-user daily counters (vision, console messages, proposals), settle with `usage` after the call (§8) | all Claude callers |
| 16 | ~~Background jobs~~: not in v1 (D8 follow-ups). No `background: true` function and no `INTERNAL_JOB_SECRET` | — |
| 17 | No secrets in outputs or logs; generic errors `{ error: { code, message } }`; audit trail for every proposal state change | all |

## 8. Rate limits and cost control (D3, D8 #5, D8 #13)

**Netlify Free plan: exactly two code-based rules.** No other function may add `config.rateLimit`.

| Rule | Route | Setting | Why |
|---|---|---|---|
| 1 | `/api/vision` | `{ windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] }` | Costs Claude tokens |
| 2 | `/api/drinks/*` | `{ windowLimit: 60, windowSize: 60, aggregateBy: ["ip", "domain"] }` | Public (D8 #4), spends TheCocktailDB quota |

**Blobs counters** (store **`budgets`**, strong consistency, keys by UTC day; key builders are `blobKeys` in
`src/shared/contracts/blobs.ts`; D8 follow-ups):

| Counter | Key | Applies to |
|---|---|---|
| Claude tokens, all routes | `blobKeys.claudeTokens(day)` | vision, chat |
| Claude tokens used by vision | `blobKeys.visionTokens(day)` | vision (for the 70 % cap) |
| Vision calls per user | `blobKeys.visionCalls(sub, day)` | vision (accounts are free, so the IP rule alone isn't enough) |
| Console messages and proposals per user | `blobKeys.consoleCount(kind, sub, day)` | console routes (`super_admin` only) |

`sub` comes from a verified token, never from client text.

**`DAILY_TOKEN_BUDGET`** (not secret, Functions scope):
1. **Reserve before the call:** read the counter; if `used + reserve > budget` (reserve = an input estimate +
   `max_tokens` for this call) → 429 `budget_exceeded` with `Retry-After` (seconds to UTC midnight) and a friendly
   message. Otherwise write `used + reserve` with `onlyIfMatch` (≤ 3 tries) **before** calling Claude. Never call
   Claude first and check after.
2. **Settle after the call:** replace the reserve with `usage.input_tokens + usage.output_tokens` (same etag loop).
   If the call fails, keep the reserve (stricter). If the write fails, log the code only.
3. `DAILY_TOKEN_BUDGET` is **required**: missing, non-numeric or ≤ 0 → **503 `budget_not_configured`** (fail closed)
   before any paid call; a Blobs read or write error → fail closed (503).
4. **Vision may use at most 70 %** of the daily budget (D8 follow-ups), so public vision traffic can't lock the lead
   out of console fixes.
5. Chat reserves before **every** model call in the tool loop and on each `continue`, not only at the start.
6. Backstop: the lead's monthly spend limit in the Claude Console (D8 #13).

**Upstream:** TheCocktailDB through the Blobs cache only. I don't recommend a per-IP Blobs counter on drinks: it
would store IPs (privacy) and rule 2 plus the cache already bound it **(inference)**.

## 9. Environment variables and secrets

| Name | Secret | Scope | Used by | Notes |
|---|---|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Functions | vision, chat, background | Never `ANTHROPIC_BASE_URL` on Netlify |
| `GITHUB_TOKEN` | yes | Functions | approve, `read_file` (D8 #9) | Fine-grained, this repo, Contents RW, 30–90 days (D2) |
| `GITHUB_REPO`, `GITHUB_BRANCH` | no | Functions | approve | |
| ~~`INTERNAL_JOB_SECRET`~~ | — | — | — | Not used in v1 (no background jobs). Don't create it |
| `GITHUB_API_URL` | no | **local only** | tests under `netlify dev` | Never set on Netlify. Honoured only under `netlify dev` and only for a loopback host |
| `COCKTAILDB_API_KEY` | yes in prod | Functions | drinks | `1` in dev |
| `DAILY_TOKEN_BUDGET` | no | Functions | all Claude callers | Required: unset/invalid → 503 `budget_not_configured` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | no | Builds + Functions | browser client, every function | The only Supabase values, ever (D7) |

Never: `sb_secret_…`, a service-role key, `CONSOLE_PASSWORD_HASH`, `SESSION_SECRET`, `INTERNAL_JOB_SECRET`,
`ANTHROPIC_BASE_URL`; `GITHUB_API_URL` never on Netlify. **Secrets must not have the
Builds scope**, because agent-editable tests run during the build (C6). Changing a value needs a new deploy.

## 10. Privacy

Photos are processed in memory only. No location (D6). My bar, favourites and preferences stay on the device
(D8 #3). Supabase holds the email or Google identity and the role. Logs hold no request bodies, IPs, tokens or
emails. Account deletion is by email to the owner for v1 (D8 #12). Third parties to list in the privacy notice:
Anthropic, TheCocktailDB, Supabase, Google (only for Continue with Google).

## 11. Residual risks (accepted for v1 unless the lead says otherwise)

| # | Risk | Sev. | Why it remains | Mitigation / next step |
|---|---|---|---|---|
| R1 | XSS in the lead's browser while they're freshly signed in can still Approve | High | The session lives in `localStorage` (D7); the 5-minute window doesn't stop script running in the same tab | Strict CSP, raw-HTML flags and lint; **turn on MFA (`aal2`) for `super_admin`** (D8 #7 recommends it) |
| R2 | Obfuscated build-time code in an agent-written test (C6) evades the regex flags | High | Regexes are tripwires, not a sandbox | **Accepted build guards (D8 follow-ups):** the final build step fails if any tracked file changed (`scripts/check-tree-clean.mjs`); functions get their own typecheck; secrets stay off the Builds scope. **Before Approve is switched on in production:** prototype a sandboxed test run (no network, read-only tree) for agent-written tests. Owners: `netlify-engineer`, `software-architect` |
| R3 | `read_file` uses the read/write token (D8 #9) | Medium | One token for now | Separate read-only fine-grained token later |
| R4 | Approve deploys to production with no preview (D4) | High | The lead's decision | Diff review, all checks above, fast rollback runbook |
| R5 | Budget counters aren't atomic; parallel calls can overshoot | Low | Blobs has no atomic increment | Reserve-before-call with `onlyIfMatch` makes overshoot rare; worst case ≤ concurrency × `max_tokens`; Anthropic spend limit backstop |
| R6 | Anonymous scraping of drinks within 60/min per IP from many IPs | Low | Free plan rules are per IP | Cache; Premium key quota; watch usage monthly |
| R7 | Agent proposes misleading docs (`docs/**` is writable) that later steer other agents | Medium | Docs are in scope for agents (CLAUDE.md) | `docs/decisions.md`, `docs/security/**`, `docs/runbooks/**`, `docs/adr/**`, `docs/06-auth-and-roles.md` are denied; human review of doc diffs |
| R10 | A new human-written test of human-only code lands under a name the deny-list doesn't know, and an agent later rewrites it | Medium | The test-name deny-list is a list | New guard and security tests go in `tests/guards/` or `tests/security/` (whole folders denied); Wave 3 checklist item |
| R8 | `public/manifest.webmanifest` and `index.html` are agent-editable | Medium | Needed for normal UI work | Flags on external scripts; CSP; diff review |
| R9 | Supabase facts PENDING VERIFICATION (token lifetime, auth rate limits, `amr` after refresh) | Medium | supabase.com was blocked when 06 was written | QA real-project checks before release (05 §2) |

## 12. Open questions for the lead

1. ~~Extra write-denies~~: accepted in the Wave 2 reviews; widened in the fix round (§6).
2. ~~Console budget reserve~~: accepted, vision ≤ 70 % (D8 follow-ups).
3. **MFA for `super_admin`**: recommended (R1), not required for v1 (D8 #7). Still recommended before Approve is
   switched on in production.

## 13. Wave 3 review checklist (every PR touching functions, headers, env, auth, tokens, allow-list or agent capabilities)

I sign off with "security review: pass" only when every applicable box is ticked, with the test that proves it.

**Every function**
- [ ] Paid or code-changing routes call `authorize(req)` first; public drinks never calls Claude or GitHub.
- [ ] Input validated with the shared Zod contract from `src/shared/contracts/`; unknown fields stripped or rejected.
- [ ] Outbound `fetch` has `AbortSignal.timeout`; the SDK finishes before 60 s.
- [ ] Sets `content-type`, `cache-control` (`no-store` for private data) and `x-content-type-options: nosniff`.
- [ ] Errors are `{ error: { code, message } }`; no upstream bodies, stack traces, headers, tokens or env values.
- [ ] No logging of bodies, photos, IPs, emails, tokens or JWT payloads.
- [ ] Only rules 1 (`/api/vision`) and 2 (`/api/drinks/*`) have `config.rateLimit`.
- [ ] No `background: true` function and no `INTERNAL_JOB_SECRET` anywhere (v1).

**Claude callers (vision, chat)**
- [ ] Rule 13: model from the server map, unknown alias refused; chat `max_tokens` 8,000, effort `low`; `system`, `tools` set server-side; body fields ignored.
- [ ] Rule 14: ≤ 40 messages, ≤ 32 KB each, ≤ 160 KB total, otherwise 400 `history_too_long`; never trimmed server-side; text-only client messages.
- [ ] Budget: `DAILY_TOKEN_BUDGET` required (503 `budget_not_configured`); reserve before **each** call (tool loop and `continue` included); settle with `usage`; Blobs error → fail closed; store `budgets`.
- [ ] Vision ≤ 70 % of the daily budget; per-user daily counters for vision and console.
- [ ] Anthropic base URL fixed in code; nothing reads `ANTHROPIC_BASE_URL`.
- [ ] `stop_reason` checked (`refusal`, `max_tokens`) before using content; tool input Zod-validated.
- [ ] Vision: one image, magic-byte type check, size cap, no tools, output limited to canonical names, photo never stored.

**Console and Approve**
- [ ] Rules 1–4 in order; `x-pb-console`, `Origin`, `Sec-Fetch-Site` on every POST.
- [ ] `checkProposal` called at propose and on the re-read record at approve; no bypass flag or "force" path.
- [ ] Tree entries `100644` blobs only; non-forced ref update; base-SHA conflict; etag state machine.
- [ ] Proposal ids are server-generated and use `-`, never `:`.
- [ ] `GITHUB_API_URL` honoured only under `netlify dev` and only for loopback; a test proves production ignores it.
- [ ] Only commit SHA and URL returned to the browser.
- [ ] Console UI renders agent text, diffs and file contents as text (no `innerHTML`, no markdown-to-HTML without a sanitiser) and shows bidi or control characters visibly.

**Allow-list**
- [ ] Every new human-only file or test is covered by a deny rule (new guard tests go in `tests/guards/`), with a vector in `tests/unit/allowlist.test.ts`.
- [ ] No deny rule removed or narrowed without the lead's approval.
- [ ] `tests/unit/allowlist.test.ts` passes, including the shared vectors in `src/shared/contracts/allowlist-vectors.ts`.

**Front end and headers**
- [ ] CSP `connect-src 'self' https://<exact-ref>.supabase.co` (no wildcard), `script-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`.
- [ ] Browser auth uses `@supabase/auth-js` only in `src/lib/supabase.ts` / `src/auth/**`; `@supabase/supabase-js` is not a dependency.
- [ ] Access token only in `Authorization: Bearer`; never in URLs or logs; SW never touches `/api/*` or `/auth/*`.
- [ ] No `VITE_` secret; `check:secrets` passes on `dist/`.

**Build**
- [ ] The tree-clean step runs last and fails on any changed tracked file; functions have their own typecheck.
- [ ] A sandboxed test-run prototype exists before Approve is switched on in production (R2).

**Tests that must exist and pass** (with `qa-engineer`)
- [ ] `tests/unit/allowlist.test.ts`.
- [ ] Function tests: auth matrix (06 §13), request checks, reauth, both allow-list entry points, TOCTOU, concurrent approve, rule 13/14 enforcement, budget fail-closed and the 70 % cap, `GITHUB_API_URL` gating.
- [ ] No `.skip`/`.only` anywhere; no test deleted without the lead's approval.

## Sources

* OWASP Top 10:2025 — https://top10.owasp.org/2025/ (notes: `knowledge/security-expert/docs/owasp-top10-2025.md`)
* OWASP LLM01:2025 Prompt Injection — https://genai.owasp.org/llmrisk/llm01-prompt-injection/ (notes: `knowledge/security-expert/docs/owasp-llm01-prompt-injection.md`)
* GitHub fine-grained personal access tokens — https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens (notes: `knowledge/security-expert/docs/github-fine-grained-tokens.md`)
* GitHub REST contents, trees, commits, refs — see `04-agent-console.md` sources
* Netlify functions limits, background functions, rate limiting, env vars — see `03-architecture-netlify.md` sources
* Trojan Source (CVE-2021-42574) — https://trojansource.codes/
* Sign-in and roles — `06-auth-and-roles.md` and its sources
