---
name: agent-authoring
description: "Write and maintain Claude Code subagent files in .claude/agents/ and skill files in .claude/skills/ for this project, including frontmatter, personas and tool limits. Use when creating, changing or reviewing an agent or skill."
metadata:
  roster-id: S02
  owner: meta-agent
---

# Agent and skill authoring

## Subagent files (`.claude/agents/<id>.md`)
- YAML frontmatter must start on line 1. Required: `name` (≤ 256 chars, no `:`, doesn't start with `-`) and `description`. Files missing either are skipped.
- Useful optional fields: `tools` (comma list; omit `Agent` so experts can't start other agents), `model` (`opus`, `sonnet`, `haiku`, `fable`, a full ID, or `inherit`), `skills` (YAML list, up to 32 preloaded; full text is injected), `color` (`red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan`), `effort`.
- Body = system prompt. In this repo every body has: role, `## Personality` (the Agent Console shows its first paragraph), `## Before you answer` (read every file in `knowledge/<name>/` first and prefer it over memory), responsibilities, how to work, hand-off rules, and boundaries.
- Every agent has `knowledge/<name>/docs/` (official-doc notes with source links and date) and `knowledge/<name>/examples/` (2–3 worked examples that run). `knowledge/verify.sh` must pass after any change.
- Description: say what the agent does and when to use it in one or two sentences. Detail goes in the body (it only loads when the agent runs).
- Only the orchestrator gets the `Agent` tool.

## Skill files (`.claude/skills/<name>/SKILL.md`)
- Frontmatter: `name` (matches the folder), `description` (key use case first; description + when_to_use are cut at 1,536 chars). Never set `disable-model-invocation: true` on a skill an agent preloads: preloading is then impossible.
- Keep the body short and imperative: once loaded it stays in context every turn. Link to `docs/` for background.
- Don't name a project skill after a bundled one (`claude-api`, `code-review`, `verify`, `run`, `debug`, `loop`…): yours would replace it.

## Wiring
- `docs/expert-roster.md` is the source of truth for which agent has which skill. Update it in the same change.
- After any change, check: every name in a `skills:` list exists as a folder; YAML parses; no agent preloads more than 32 skills. Script: `knowledge/meta-agent/examples/03-validate-team.ts`.
- Validate with `claude plugin validate .claude/agents` when available.

## Changes go through the lead
`.claude/` is not editable from the Agent Console (allow-list). Agent and skill changes are made in a normal session and approved by the lead.
