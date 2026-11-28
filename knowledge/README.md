# Agent knowledge

Each agent in `.claude/agents/` has its own folder here. Agents are told (section **Before you answer** in their file) to read every file in their folder first and to prefer it over memory.

```
knowledge/<agent-name>/
  docs/       reference notes taken from the official documentation; every note links its sources and the date read
  examples/   two or three small, correct worked examples that show what good looks like
```

All docs were read on **2026-11-28**. Re-check the linked source when something looks out of date, and ask `meta-agent` to update the folder.

## What each agent knows

| Agent | Sources in `docs/` | Examples (all run: see below) |
|---|---|---|
| `orchestrator` | Claude Code subagents (parallel, chaining, limits, `Agent(...)` allow-list); Anthropic "Building effective agents" | A parallel plan in waves; good vs bad hand-off routing; a hand-off parser + same-file conflict check |
| `meta-agent` | Claude Code subagents and skills docs; Agent Skills best practices | Annotated agent file; good vs weak skill; a validator for the whole `.claude/` team + knowledge folders |
| `software-architect` | Nygard's ADRs; Netlify limits as design constraints; Zod contracts | ADR 0001 (ranking runs in the browser); a shared request/response contract; an endpoint "fits the platform" check |
| `api-integration-expert` | TheCocktailDB API (endpoints, fields, key `1` vs Premium, attribution) | Lookup response → recipe without inventing anything; cached fetch with timeout, retries and schema-drift handling |
| `mobile-pwa-expert` | MDN manifest, installability, service workers, caching; web.dev install criteria and install prompt | Manifest + installability checker; offline service worker proven in Chromium; install button (Android) and help (iPhone) proven in Chromium |
| `security-expert` | OWASP Top 10:2025, Password Storage, Session Management, CSRF, LLM01 Prompt Injection; GitHub fine-grained tokens | scrypt at OWASP parameters; `__Host-` signed session cookie + CSRF checks; path allow-list + content flags against 18 attack paths (password gate and cookie superseded by D7; kept as reference) |
| `agent-console-engineer` | Claude Messages API, models, streaming, tool use; GitHub contents and Git Data (trees, commits, refs) APIs | Streaming chat function (real SDK vs. a mock speaking the documented SSE format); tool-use loop with `propose_change`; atomic multi-file commit with conflict handling |
| `netlify-engineer` | Netlify Functions API and limits, background functions, env vars, Blobs, headers, rate limiting | A production-shaped function; `_headers` + `netlify.toml` with a checker; idempotent background job |
| `ui-designer-apple-liquid-glass` (Sable) | Apple HIG Materials/Liquid Glass, Color, Typography, Motion, Accessibility contrast | Glass tokens with a worst-case contrast checker; glass tab bar proven in Chromium (Increase Contrast, Reduce Motion); HIG type scale |
| `ux-designer-apple-hig` (Wren) | Apple HIG Tab bars, Sheets, Onboarding, Privacy, Accessibility; WCAG 2.2 | Snap-flow spec with all states and acceptance criteria; microcopy good vs bad; add-ingredient sheet proven in Chromium |
| `qa-engineer` | Playwright emulation, network/offline/service workers, accessibility with axe | A Playwright suite (8 tests) on a fixture app: camera flow, axe, regression catching |
| `mixology-expert` | TheCocktailDB data quirks; balance ratios (Jerry Can, Runamok, PopSci); food pairing; IBA; National Bartenders articles | Parsing real recipes; ranking for "my bar"; balance tie-breaker |
| `supabase-auth-engineer` (Juno) | supabase-js / auth-js 2.119.2 source (client, flows, getClaims/JWKS, amr); RLS design proven on PostgreSQL 16. **supabase.com, developers.google.com and postgresql.org notes PENDING VERIFICATION** (hosts blocked; see `docs/00-sources-and-verification-status.md`) | Token + role check in every function (mock JWKS + PostgREST); Approve step-up (recent sign-in); `profiles` + RLS + triggers proven on a real throwaway PostgreSQL |

## Running the examples

```bash
cd knowledge
npm install
./verify.sh
```

Needs Node 22.18 or later (it runs `.ts` files directly) and Playwright's Chromium. `supabase-auth-engineer/examples/03-profiles-rls` also needs **PostgreSQL 14+ binaries** (`initdb`, `pg_ctl`, `psql` on PATH or in `/usr/lib/postgresql/<v>/bin`); it starts a throwaway server on a Unix socket in a temp folder and deletes it. When run as root it uses the `postgres` OS user. No npm package was added for D7: the Supabase examples use a local mock that follows supabase-js's wire format. No network or API keys: examples use responses recorded from the live APIs on 2026-11-28 and local mock servers that follow the documented wire formats. `knowledge/package.json` is only for these examples, not the app.

## Things the examples caught (now in the notes)
* `@anthropic-ai/sdk` 1.14 sends the key as `authorization: Bearer …` and `anthropic-version: 2026-10-21`, and honours `ANTHROPIC_BASE_URL` (never set it on Netlify).
* Netlify `_headers` don't apply to function responses: functions set their own headers. Env var changes need a redeploy.
* OWASP scrypt parameters (N=2^17, r=8) need `maxmem` above Node's 32 MiB default. OWASP recommends `__Host-` session cookies (Path=/).
* Regular glass at 0.72 opacity failed contrast for muted text over a white photo (now 0.80). HIG's 35% dimming under clear glass is not enough over a white photo; clear glass is for icons with a 55% dim layer.
* TheCocktailDB: `strIBA` can be null on IBA drinks (use tags too); "Juice of 1/2" measures; the same ingredient can appear twice (juice and garnish); some specs differ from modern bar specs.
* axe outside the test runner needs pages from `browser.newContext()`.
* Supabase auth guard: a first version passed its tests even with the function's own signature check removed, because the mock PostgREST also rejected forged tokens. The function's check is now tested on its own (mutation-tested).
* Supabase RLS: with RLS on and no UPDATE policy, an UPDATE silently changes 0 rows; the `revoke` makes it an explicit `permission denied`, and the guard trigger still blocks role changes if a grant is ever added.
