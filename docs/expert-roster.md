# Expert roster: the agent team for Pocket Bartender

> Decision (2026-11-28): Pocket Bartender is a **PWA on Netlify**: a static front end, Netlify Functions for the Claude and GitHub calls, and **no other servers**.
> **Changed by D7 (2026-11-28):** sign-in and roles now use Supabase Auth (an external service); a 13th agent, `supabase-auth-engineer`, owns it. See [decisions.md](decisions.md).
> This roster lists the agents (experts) needed to design, build, test and deploy the app and to run its Agent Console. Each agent becomes a file in `.claude/agents/<id>.md`. Background research: [README.md](README.md).

## 1. The team

13 agents: the 11 required roles, plus two added roles (**mixology-expert**, and **supabase-auth-engineer** added by D7) explained in section 4.

| # | Agent id | Persona | One-line job |
|---|----------|---------|--------------|
| 1 | `orchestrator` | — | Runs the team: turns goals into a plan, sends each task to the right expert, enforces review and approval gates, and reports progress to the project lead. |
| 2 | `meta-agent` | — | Builds and improves the agents themselves: writes and tunes the `.claude/agents` files, their prompts and personas, and checks how well they perform. |
| 3 | `software-architect` | — | Owns the overall design (static front end + Functions + Blobs, no other servers), the module boundaries and data contracts, and records decisions as ADRs. |
| 4 | `api-integration-expert` | — | Integrates the external data APIs behind Functions: TheCocktailDB (recipes) and the photo → ingredients Claude call, including caching, normalisation, error handling, quotas and terms of use. |
| 5 | `mobile-pwa-expert` | — | Builds the installable front end: manifest, service worker, offline mode, the camera and photo-resize flow, and install on iPhone and Android. |
| 6 | `security-expert` | — | Threat-models and reviews everything: secrets, Supabase sign-in and roles (D7), the GitHub token, the path allow-list, CSP/CSRF, privacy, and rate and cost limits. |
| 7 | `agent-console-engineer` | — | Builds and runs the Agent Console: the agent list, chat with Claude from Functions, background jobs, and proposals that commit to GitHub only after Approve. |
| 8 | `ui-designer-apple-liquid-glass` | **Sable** | Designs the visual layer in Apple's Liquid Glass style: translucent materials, depth, typography, colour, icons and motion, as a token-based design system. |
| 9 | `ux-designer-apple-hig` | **Wren** | Designs flows and interactions following Apple's Human Interface Guidelines: snap → confirm → results, navigation, install education, content and accessibility. |
| 10 | `qa-engineer` | — | Owns quality: the test strategy, unit/contract/E2E/accessibility/security tests, device matrix, release checks and bug triage. |
| 11 | `netlify-engineer` | — | Owns the platform: Netlify site config, builds and deploys, Functions/Blobs settings, environment variables, headers, rate-limit rules, previews and rollbacks. |
| 12 | `mixology-expert` *(added)* | — | Owns drink knowledge: ingredient names and synonyms, the "perfect drink" scoring, balance and food pairing rules, and responsible-drinking content. |
| 13 | `supabase-auth-engineer` *(added, D7)* | **Juno** | Owns sign-in with Supabase Auth (email/password, Google), the `profiles` table with RLS and the `user`/`super_admin` role, and the token + role check every function runs. |

> **Weather is out of scope (decision D6, 2026-11-28).** The original brief listed an Open-Meteo (weather) role. The lead decided Pocket Bartender is not a weather app, so the `open-meteo` skill (S13) and every weather feature, endpoint, cache and location prompt were removed. `api-integration-expert` keeps TheCocktailDB and the photo → ingredients call.

## 2. Skills and who shares them

Skill ids are used again in section 3. **Owner** is the agent accountable for the skill; **also** are agents that need it to do their own job.

### Leadership and the agent system

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S01 team-orchestration` | Breaking goals into tasks, sequencing, delegation, hand-offs, status reporting, escalating decisions to the lead | orchestrator | software-architect, meta-agent |
| `S02 agent-authoring` | Claude Code subagent format (`.claude/agents/*.md`, YAML frontmatter `name`, `description`, `model`, `tools`, `effort`, `color`; body = system prompt), personas, tool scoping | meta-agent | orchestrator, agent-console-engineer |
| `S03 prompt-engineering-and-evals` | Writing and tuning prompts, labelled eval sets, regression checks when prompts or models change | meta-agent | agent-console-engineer, api-integration-expert, mixology-expert, qa-engineer |
| `S04 technical-writing` | ADRs, docs in `docs/`, READMEs, runbooks, clear change summaries | software-architect | orchestrator, meta-agent, netlify-engineer, security-expert |

### Architecture and code

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S05 architecture-and-contracts` | Static-plus-Functions design, module boundaries, typed API contracts between front end and Functions, data flow, ADRs | software-architect | netlify-engineer, security-expert, agent-console-engineer, orchestrator |
| `S06 typescript` | Strict TypeScript for browser and Node, shared types, Zod schemas | software-architect | mobile-pwa-expert, api-integration-expert, agent-console-engineer, netlify-engineer, qa-engineer, mixology-expert |
| `S07 frontend-implementation` | Vite build, components, state, IndexedDB ("My bar"), camera `<input capture>`, client-side image resize, streaming UI | mobile-pwa-expert | agent-console-engineer, ui-designer-apple-liquid-glass |

### Netlify platform

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S08 netlify-functions` | Modern `(req, context) => Response` API, `config.path`/`method`, limits (60 s sync and streaming, 15 min background, 6 MB / 20 MB / 256 KB payloads), streaming, background functions and their retries | netlify-engineer | agent-console-engineer, api-integration-expert, software-architect, security-expert |
| `S09 netlify-platform` | `netlify.toml`, `_headers`, `_redirects`, builds, Deploy Previews, continuous deployment from `main`, build hooks, rollbacks, `netlify dev` | netlify-engineer | mobile-pwa-expert, qa-engineer, security-expert |
| `S10 netlify-blobs` | `@netlify/blobs` stores, eventual vs strong consistency, `onlyIfNew`/`onlyIfMatch`, caching and job state | netlify-engineer | agent-console-engineer, api-integration-expert |
| `S11 env-and-secrets-config` | Function-scoped env vars marked secret, contexts, rotation, keeping secrets out of the bundle | netlify-engineer | security-expert, agent-console-engineer, api-integration-expert |

### Data APIs and domain

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S12 rest-integration` | HTTP clients in Functions, timeouts, retries/backoff, caching, recorded fixtures, schema drift detection | api-integration-expert | agent-console-engineer, netlify-engineer, qa-engineer |
| ~~`S13 open-meteo`~~ | **Removed (D6):** weather is out of scope. The id is not reused. | — | — |
| `S14 thecocktaildb` | Endpoints, drink-record fields, free key `1` vs Premium (multi-ingredient filter, full lists), image URLs, attribution, "never invent a recipe" | api-integration-expert | mixology-expert, qa-engineer |
| `S15 mixology-and-pairing` | Ingredient canonical names and synonyms, required vs garnish, balance templates (2:1:1 sour, punch), scoring weights, food pairing | mixology-expert | api-integration-expert, ux-designer-apple-hig |
| `S16 responsible-drinking-content` | Alcohol labelling, mocktail alternatives, age notice, allergen disclaimer, no health claims | mixology-expert | ux-designer-apple-hig, security-expert |

### Claude and GitHub

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S17 claude-api` | Messages API via `@anthropic-ai/sdk`, current model IDs, `effort`, vision input and image sizing, structured outputs, streaming events, tool use loop, `refusal` handling, prompt caching, token budgets | agent-console-engineer | api-integration-expert (photo → ingredients), meta-agent, software-architect, security-expert |
| `S18 github-rest-commits` | Contents API and Git Data API (trees, commits, refs) for atomic multi-file commits, conflict detection, branch/PR variant, API version header | agent-console-engineer | security-expert, netlify-engineer |
| `S19 approval-pipeline` | Propose → diff → Approve → commit → redeploy state machine, path allow-list enforced on the server, audit trail, idempotency | agent-console-engineer | security-expert, orchestrator, meta-agent, qa-engineer |

### PWA, design and accessibility

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S20 pwa` | Manifest, icons (192/512/maskable), service worker caching strategies, offline, `beforeinstallprompt` on Android, Share ▸ Add to Home Screen on iOS, standalone detection, when to consider Capacitor | mobile-pwa-expert | netlify-engineer, qa-engineer, ux-designer-apple-hig, software-architect |
| `S21 apple-liquid-glass-visual-design` | Liquid Glass materials (translucency, blur, layering, depth), SF-style typography, colour and dark mode, icons, motion, and solid fallbacks under "Reduce Transparency" | ui-designer-apple-liquid-glass | ux-designer-apple-hig, mobile-pwa-expert |
| `S22 apple-hig-interaction-design` | HIG navigation (tab bar, sheets), gestures with tap alternatives, safe areas, feedback and empty/error states, onboarding, microcopy | ux-designer-apple-hig | ui-designer-apple-liquid-glass, mobile-pwa-expert, agent-console-engineer |
| `S23 design-system-tokens` | Tokens (colour, glass levels, spacing, radius, type scale, motion) shared between design and CSS custom properties | ui-designer-apple-liquid-glass | ux-designer-apple-hig, mobile-pwa-expert |
| `S24 accessibility-wcag22` | WCAG 2.2 AA (target size, focus not obscured, accessible authentication, contrast on glass), VoiceOver/TalkBack, live regions, reduced motion | ux-designer-apple-hig | ui-designer-apple-liquid-glass, mobile-pwa-expert, qa-engineer, agent-console-engineer |

### Security, quality and operations

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S25 threat-modeling-and-web-security` | Threat models, OWASP risks, CSP, CSRF, cookies, prompt-injection and supply-chain risks, secret scanning | security-expert | agent-console-engineer, netlify-engineer, software-architect, qa-engineer |
| `S26 auth-and-sessions` | Session and access rules since D7: session storage and its XSS risk, Bearer tokens, sign-out, super_admin-only console, step-up sign-in for Approve (replaces the old password gate) | security-expert | agent-console-engineer, supabase-auth-engineer |
| `S27 privacy` | Photo handling (process in memory, no storage), no location, privacy notice | security-expert | ux-designer-apple-hig, api-integration-expert |
| `S28 rate-limits-and-cost-control` | Netlify `config.rateLimit` (2 rules on Free, 5 on Pro), Blobs counters, daily Claude token budget, `max_tokens`, upstream quotas (TheCocktailDB) | security-expert | netlify-engineer, agent-console-engineer, api-integration-expert, orchestrator |
| `S29 automated-testing` | Vitest unit/contract/function tests with mocks and fixtures, Playwright E2E on phone viewports, axe accessibility checks | qa-engineer | mobile-pwa-expert, api-integration-expert, agent-console-engineer, netlify-engineer, mixology-expert |
| `S30 security-testing` | Allow-list fuzzing, auth/CSRF tests, double-approve and retry idempotency tests, bundle secret grep | qa-engineer | security-expert, agent-console-engineer |
| `S31 device-and-pwa-testing` | Real-device install and offline checks (iPhone Safari/Chrome, Android Chrome/Samsung), DevTools installability (Lighthouse has no PWA category since v12) | qa-engineer | mobile-pwa-expert |
| `S32 performance` | Lighthouse CI budgets on mobile, bundle size, image sizes, cold starts, cache hit rates | qa-engineer | mobile-pwa-expert, netlify-engineer |
| `S33 ci-cd-and-release` | Build pipeline (lint, typecheck, tests, secret grep, E2E on Deploy Preview), release checklist, rollback | netlify-engineer | qa-engineer, security-expert, orchestrator |

### Sign-in and roles (added by D7)

| Skill | What it covers | Owner | Also |
|---|---|---|---|
| `S34 supabase-auth-flows` | supabase-js client (URL + publishable key, PKCE), sign up with email confirmation, log in, log out, forgot/reset password, Continue with Google, redirect URLs, sending the token to `/api/*` | supabase-auth-engineer | mobile-pwa-expert, ux-designer-apple-hig, netlify-engineer |
| `S35 supabase-rls-and-roles` | `profiles` table, `user`/`super_admin`, RLS read-own-row, no API writes, sign-up trigger, role guard, owner-only super_admin grant | supabase-auth-engineer | security-expert, qa-engineer |
| `S36 supabase-jwt-in-functions` | Token check (JWKS, ES256/RS256) and role read in every function, route-role matrix, Approve step-up, background jobs, fail-closed errors | supabase-auth-engineer | security-expert, agent-console-engineer, software-architect, qa-engineer |

## 3. Skills per agent

| Agent | Skills (owner skills in **bold**) |
|---|---|
| orchestrator | **S01**, S02, S04, S05, S19, S28, S33 |
| meta-agent | **S02**, **S03**, S01, S04, S17, S19 |
| software-architect | **S04**, **S05**, S01, S06, S08, S17, S20, S25, S36 |
| api-integration-expert | **S12**, **S14**, S03, S06, S08, S10, S11, S15, S17, S27, S28, S29 |
| mobile-pwa-expert | **S07**, **S20**, S06, S09, S21, S22, S23, S24, S29, S31, S32, S34 |
| security-expert | **S25**, **S26**, **S27**, **S28**, S04, S05, S08, S09, S11, S16, S17, S18, S19, S30, S33, S35, S36 |
| agent-console-engineer | **S17**, **S18**, **S19**, S02, S03, S05, S06, S07, S08, S10, S11, S12, S22, S24, S25, S26, S28, S29, S30, S36 |
| ui-designer-apple-liquid-glass (Sable) | **S21**, **S23**, S07, S22, S24 |
| ux-designer-apple-hig (Wren) | **S22**, **S24**, S15, S16, S20, S21, S23, S27, S34 |
| qa-engineer | **S29**, **S30**, **S31**, **S32**, S03, S06, S09, S12, S14, S19, S20, S24, S25, S33, S35, S36 |
| netlify-engineer | **S08**, **S09**, **S10**, **S11**, **S33**, S04, S05, S06, S12, S18, S20, S25, S28, S29, S32, S34 |
| mixology-expert | **S15**, **S16**, S03, S06, S14, S29 |
| supabase-auth-engineer (Juno) | **S34**, **S35**, **S36**, S04, S05, S06, S07, S08, S11, S19, S24, S25, S26, S27, S28, S29, S30 |

Most-shared skills: **S06 TypeScript** (8 agents), **S29 automated testing** (7), **S24 accessibility** (6), **S17 Claude API** (5). These are the best candidates for shared Claude Code skills (`.claude/skills/`) so every agent works from the same instructions.

### Where the skills and agents live

Each agent is `.claude/agents/<agent-id>.md` and lists its skills in the `skills:` frontmatter field (the full skill text is preloaded when the agent starts). Each skill is `.claude/skills/<name>/SKILL.md`; its frontmatter `metadata` records the roster id and owner. `CLAUDE.md` explains how the team works.

| Id | Skill folder | Owner |
|---|---|---|
| S01 | `.claude/skills/team-orchestration/` | orchestrator |
| S02 | `.claude/skills/agent-authoring/` | meta-agent |
| S03 | `.claude/skills/prompt-engineering-and-evals/` | meta-agent |
| S04 | `.claude/skills/technical-writing/` | software-architect |
| S05 | `.claude/skills/architecture-and-contracts/` | software-architect |
| S06 | `.claude/skills/typescript/` | software-architect |
| S07 | `.claude/skills/frontend-implementation/` | mobile-pwa-expert |
| S08 | `.claude/skills/netlify-functions/` | netlify-engineer |
| S09 | `.claude/skills/netlify-platform/` | netlify-engineer |
| S10 | `.claude/skills/netlify-blobs/` | netlify-engineer |
| S11 | `.claude/skills/env-and-secrets-config/` | netlify-engineer |
| S12 | `.claude/skills/rest-integration/` | api-integration-expert |
| ~~S13~~ | removed (D6) | — |
| S14 | `.claude/skills/thecocktaildb/` | api-integration-expert |
| S15 | `.claude/skills/mixology-and-pairing/` | mixology-expert |
| S16 | `.claude/skills/responsible-drinking-content/` | mixology-expert |
| S17 | `.claude/skills/claude-api-in-functions/` | agent-console-engineer |
| S18 | `.claude/skills/github-rest-commits/` | agent-console-engineer |
| S19 | `.claude/skills/approval-pipeline/` | agent-console-engineer |
| S20 | `.claude/skills/pwa/` | mobile-pwa-expert |
| S21 | `.claude/skills/apple-liquid-glass-visual-design/` | ui-designer-apple-liquid-glass |
| S22 | `.claude/skills/apple-hig-interaction-design/` | ux-designer-apple-hig |
| S23 | `.claude/skills/design-system-tokens/` | ui-designer-apple-liquid-glass |
| S24 | `.claude/skills/accessibility-wcag22/` | ux-designer-apple-hig |
| S25 | `.claude/skills/threat-modeling-and-web-security/` | security-expert |
| S26 | `.claude/skills/auth-and-sessions/` | security-expert |
| S27 | `.claude/skills/privacy-by-design/` | security-expert |
| S28 | `.claude/skills/rate-limits-and-cost-control/` | security-expert |
| S29 | `.claude/skills/automated-testing/` | qa-engineer |
| S30 | `.claude/skills/security-testing/` | qa-engineer |
| S31 | `.claude/skills/device-and-pwa-testing/` | qa-engineer |
| S32 | `.claude/skills/web-performance/` | qa-engineer |
| S33 | `.claude/skills/ci-cd-and-release/` | netlify-engineer |
| S34 | `.claude/skills/supabase-auth-flows/` | supabase-auth-engineer |
| S35 | `.claude/skills/supabase-rls-and-roles/` | supabase-auth-engineer |
| S36 | `.claude/skills/supabase-jwt-in-functions/` | supabase-auth-engineer |

`S17` is named `claude-api-in-functions` (not `claude-api`) so it doesn't replace Claude Code's bundled `/claude-api` skill; `S27` and `S32` are `privacy-by-design` and `web-performance` for clearer names.

## 4. Roles considered and not added

Two extra roles were added (`mixology-expert`, and `supabase-auth-engineer` by D7). The others are covered by existing agents:

| Considered | Decision | Covered by |
|---|---|---|
| **Mixology / drinks domain expert** | **Added.** The app's core value is recommendation quality, and none of the required roles owns ingredient names, scoring weights, balance, pairing or responsible-drinking content. | `mixology-expert` |
| Front-end engineer | Not added: the front end *is* the mobile PWA | `mobile-pwa-expert` (console UI: `agent-console-engineer`) |
| Accessibility specialist | Not added | Wren owns S24; Sable, mobile-pwa-expert and qa-engineer share it |
| DevOps / release engineer | Not added: no servers to run | `netlify-engineer` |
| Backend engineer | Not added: Functions are thin and split by domain | `api-integration-expert`, `agent-console-engineer`, `netlify-engineer` |
| **Supabase auth engineer** | **Added by D7.** Sign-in, sessions, RLS and the role check in every function are a security-critical area that spans browser, functions and database; none of the existing roles owned all three. | `supabase-auth-engineer` |
| Prompt / ML engineer | Not added | `meta-agent` (agent prompts), `api-integration-expert` (vision prompt), shared S03 evals |
| Privacy / legal | Not added, but the lead should check API terms (TheCocktailDB Premium) before launch | `security-expert` (S27), `orchestrator` escalates |
| Product manager | Not added: you are the lead | `orchestrator` |
| Technical writer | Not added | `software-architect` owns S04; all agents document their work |

## 5. How the team works together

* **Default flow:** lead → `orchestrator` → owner agent → reviewers → `qa-engineer` → lead approves in the Agent Console → commit to `main` → Netlify deploys.
* **Required reviews (inference):**
  * Any change to Functions, headers, env vars, auth or the allow-list: `security-expert`.
  * Any UI change: Sable (visual) and Wren (UX/accessibility).
  * Any change to scoring or drink content: `mixology-expert`.
  * Any new or changed agent file: `meta-agent`, with the lead's approval.
  * Any change to sign-in, roles, RLS or SQL: `supabase-auth-engineer`, then `security-expert`.
* **Agent Console guardrails apply to every agent:** agents propose, the human approves. Agents cannot edit `netlify/`, `netlify.toml`, `.github/`, `.claude/` or dependency files through the console; those changes go through a normal human-reviewed PR (see [04-agent-console.md](04-agent-console.md)).
* **Personas and models:** every agent has a first name, a personality and a model; see [agent-brains.md](agent-brains.md). Sable and Wren were named by the lead.
* **Decisions:** all agents follow [decisions.md](decisions.md) (D1–D7).
* **Knowledge:** every agent has `knowledge/<agent-id>/docs/` (notes from the official documentation, with sources) and `knowledge/<agent-id>/examples/` (worked examples that run). Each agent file's **Before you answer** section tells it to read that folder first and prefer it over memory. See [../knowledge/README.md](../knowledge/README.md).

## Sources

* Research docs in this folder: [README.md](README.md) and files 01–05.
* Claude Code subagents (file format and fields) — https://code.claude.com/docs/en/sub-agents
