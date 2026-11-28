# 07 · Build plan

> Owner: `orchestrator` (Mara). Created 2026-11-28 with decision D7. Nothing is built yet: the repo holds docs, agents, skills and knowledge only. Each phase lists owners, reviews and its "done" check. Phases run in order; tasks inside a phase run in parallel unless they share a file.

## Phase 0: before any code (lead + team)
| Task | Owner | Done when |
|---|---|---|
| Answer the open questions in `decisions.md` (D7 questions 1–6, TheCocktailDB Premium timing, age notice) | lead | answers recorded as decisions |
| Allow `supabase.com`, `developers.google.com`, `www.postgresql.org` for one session; verify every PENDING VERIFICATION note | `meta-agent` with `supabase-auth-engineer` | no PENDING markers left, or each one explained |
| Create the Supabase project (production; plus a preview project if chosen); switch to asymmetric JWT signing keys; turn on Confirm email | lead (dashboard), runbook by `supabase-auth-engineer` | settings match `06-auth-and-roles.md` §5, §9 |
| Google OAuth client + Supabase Google provider; URL configuration (Site URL, exact redirect URLs) | lead, runbook by `supabase-auth-engineer` | sign-in works on a test page |
| Netlify site, env vars `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (Builds + Functions), `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `INTERNAL_JOB_SECRET` (Functions, secret) | lead + `netlify-engineer` | `netlify env:list` shows names only, correct scopes |

## Phase 1: skeleton and CI

> **Built 2026-11-28** (except shared contracts, deferred until the first endpoint). What exists and how to run it: `qa/phase-1.md`.

| Task | Owner | Review |
|---|---|---|
| Vite + TypeScript app shell, routing, tab bar, manifest, service worker | `mobile-pwa-expert` | Sable, Wren, `qa-engineer` |
| `netlify.toml`, `public/_headers` with CSP incl. the exact Supabase origin, function directory | `netlify-engineer` | `security-expert` |
| CI: lint, typecheck, Vitest, build, secret grep (`sk-ant-`, `github_pat_`, `ghp_`, **`sb_secret_`, `service_role`**), Playwright + axe | `netlify-engineer`, `qa-engineer` | `security-expert` |
| Shared contracts (`src/shared/contracts/`), error shape | `software-architect` | `security-expert` |

## Phase 2: sign-in and roles (D7)
| Task | Owner | Review |
|---|---|---|
| Apply `profiles.sql` in Supabase (lead runs it); port `prove-rls.ts` to `tests/sql/` | `supabase-auth-engineer` | `security-expert` |
| `netlify/functions/_shared/auth.ts` from `auth-guard.ts`; Vitest ports of examples 01–02 | `supabase-auth-engineer` | `security-expert`, `qa-engineer` |
| Sign-in sheet, create account, forgot/reset, Google, `/auth/callback|confirm|reset` pages, sign-out (per `design/auth-flows.md`) | `mobile-pwa-expert` with `supabase-auth-engineer` | Sable, Wren, `security-expert`, `qa-engineer` |
| Email templates with `token_hash` links | `supabase-auth-engineer` | Wren (copy), `security-expert` |
| Grant the owner `super_admin` (runbook §6) | lead | — |

## Phase 3: drinks and photo
| Task | Owner | Review |
|---|---|---|
| `/api/drinks/*` with auth guard, Blobs cache, rate-limit rule 2 (if confirmed) | `api-integration-expert` | `security-expert`, `qa-engineer` |
| `/api/vision` with auth guard, rule 1, Claude call, budgets | `api-integration-expert` | `security-expert`, `mixology-expert`, `qa-engineer` |
| My bar, matching and scoring, results, pairing | `mobile-pwa-expert`, `mixology-expert` | Sable, Wren, `mixology-expert`, `qa-engineer` |

## Phase 4: Agent Console (super_admin only)
| Task | Owner | Review |
|---|---|---|
| Agents page, chat, jobs, proposals with the super_admin guard; background job token forwarding | `agent-console-engineer` with `supabase-auth-engineer` | `security-expert`, `qa-engineer` |
| Approve with recent sign-in (≤ 5 min), allow-list, content flags (incl. `sb_secret_`, `service_role`), base-SHA, idempotency, audit | `agent-console-engineer` | `security-expert`, `qa-engineer` |
| "Confirm it's you" sheet | `mobile-pwa-expert` | Sable, Wren |

## Phase 5: release checks
* `security-testing` suite incl. D7 cases (`05-testing-and-accessibility.md` §2); real-project checks: `amr` timestamps survive refresh, Google `amr` method, PKCE email links from iPhone Mail, Supabase auth rate limits.
* Device matrix, accessibility (VoiceOver/TalkBack on every sign-in state), Lighthouse budgets.
* Privacy notice lists Supabase (accounts) and Google (sign-in), plus Anthropic and TheCocktailDB; account deletion path (D7 question 6).
* `qa-engineer` sign-off, then the lead deploys.
