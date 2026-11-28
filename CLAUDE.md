# Pocket Bartender

An installable web app (PWA) on Netlify: snap a photo of what you have (or what you're eating) and get the best drinks you can make. Recipes come from TheCocktailDB; Claude reads the photo. Static front end + Netlify Functions + Netlify Blobs, no servers of our own (D1); sign-in and roles via Supabase Auth (D7).

Start here: `docs/README.md` (research index) · `docs/decisions.md` (the lead's decisions D1–D7, read before any work) · `docs/expert-roster.md` (the team and its skills).

## The team

Thirteen project subagents in `.claude/agents/`, each preloaded with its skills from `.claude/skills/` through the `skills:` field, and each with its own knowledge in `knowledge/<agent-name>/` (`docs/`: notes from the official documentation with source links; `examples/`: worked examples that run — `knowledge/verify.sh`). Every agent reads its knowledge folder before answering and prefers it over memory.

| Agent | Role |
|---|---|
| `orchestrator` (**Mara**) | Runs the team; the only agent that starts other agents |
| `meta-agent` (**Otto**) | Builds and improves the agents and skills |
| `software-architect` (**Ines**) | Architecture, contracts, ADRs |
| `api-integration-expert` (**Felix**) | TheCocktailDB, the photo → ingredients call |
| `mobile-pwa-expert` (**Kit**) | Front end, PWA, service worker, camera |
| `security-expert` (**Vera**) | Threat models, security and privacy reviews |
| `agent-console-engineer` (**Theo**) | Agent Console: Claude chat, background jobs, Approve → commit |
| `ui-designer-apple-liquid-glass` (**Sable**) | Liquid Glass visual design, tokens |
| `ux-designer-apple-hig` (**Wren**) | Apple HIG flows, interaction, accessibility, copy |
| `qa-engineer` (**Pip**) | Tests, device checks, release sign-off |
| `netlify-engineer` (**Ruben**) | Netlify config, env vars, CI, deploys, rollback |
| `mixology-expert` (**Lou**) | Drink knowledge, scoring, pairing, responsible-drinking copy |
| `supabase-auth-engineer` (**Juno**) | Supabase sign-in (email, Google), profiles table, RLS, roles, the token + role check in every function |

## How the team works

- **Run the orchestrator as the main session:** `claude --agent orchestrator`. Its `tools` field allows it to start exactly the 12 experts.
- **The orchestrator runs experts in parallel.** Tasks that don't depend on each other go out at the same time, one Agent call per expert in the same turn. Dependent tasks run in order, and two agents never edit the same file at once.
- **Agents hand work to each other through the orchestrator.** Experts have no `Agent` tool, so they can't start or message each other. An expert finishes its part and ends its reply with a hand-off block; the orchestrator routes each `HANDOFF` line to the named agent with a self-contained brief:

  ```
  STATUS: done | blocked | needs-review
  SUMMARY: <3-6 lines>
  CHANGED: <files>
  HANDOFF: <agent-id>: <what they need to do and why>   (or "none")
  QUESTIONS FOR LEAD: <or "none">
  ```

- **Required reviews before "done":** `security-expert` for functions, headers, env vars, auth, tokens and the allow-list; `supabase-auth-engineer` (then `security-expert`) for sign-in, roles, RLS and SQL; Sable and Wren for UI; `mixology-expert` for scoring and drink copy; `meta-agent` (then the lead) for agent or skill files; `qa-engineer` for everything.

## Rules for every session

- Follow `docs/decisions.md`: Approve in the Agent Console commits straight to `main` (D4); Netlify **Free** plan, so only 2 rate-limit rules: `/api/vision` plus one more (was `/api/console/login`; D7 proposes `/api/drinks/*`, lead to confirm) (D3, D7); a fine-grained PAT with Contents read/write on this repo only (D2); external drink-making articles are links, never proxied (D5); no weather (D6); Supabase sign-in, and only `super_admin` may use the Agent Console; every function checks the token and role (D7).
- Secrets live only in Netlify env vars scoped to Functions. Never put keys, tokens or env values in code, docs, logs or replies.
- Supabase: use only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. Never create, request or use a Supabase secret or service-role key. `super_admin` is granted only by the project owner in the Supabase dashboard.
- Recipes come only from TheCocktailDB. Never invent a recipe, measure or substitution.
- Agent Console proposals may only touch `src/`, `public/` (not `_headers`, `_redirects`, `sw.js`), `tests/`, `docs/`, `index.html`. Changes to `.claude/`, `CLAUDE.md`, `netlify/`, `netlify.toml`, `.github/` and dependency files are made in normal sessions with the lead's approval.
- Never skip or disable a test to get a green build.
