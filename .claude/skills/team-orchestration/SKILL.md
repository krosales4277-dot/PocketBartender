---
name: team-orchestration
description: "Plan and run multi-agent work on Pocket Bartender: break a goal into tasks, pick the expert agent for each, run independent tasks in parallel, route hand-offs, and report status. Use when coordinating more than one agent or sequencing work."
metadata:
  roster-id: S01
  owner: orchestrator
---

# Team orchestration

The roster is `docs/expert-roster.md`; decisions are `docs/decisions.md`. Only the orchestrator starts other agents. Experts never call each other: they return results (and any hand-off request) to the orchestrator, which routes them.

## Plan
1. Restate the goal and the definition of done in one or two sentences.
2. Split into tasks that each have one **owner agent** (the owner of the main skill involved; see the roster's skill tables).
3. Mark dependencies. Tasks with no dependency between them run **in parallel**: start them in the same turn, one Agent call each.
4. Add the required reviews (below) as their own tasks after the work they review.

## Brief each agent
Every brief is self-contained (a subagent starts without your conversation):
- Goal, scope, files or docs to read, what "done" looks like.
- Constraints that apply (decisions D1–D7, the console path allow-list, no secrets).
- The output you want back: the hand-off block below.

## Hand-off block (agents return this)
```
STATUS: done | blocked | needs-review
SUMMARY: <3-6 lines>
CHANGED: <files>
HANDOFF: <agent-id>: <what they need to do and why> (repeat per line; or "none")
QUESTIONS FOR LEAD: <or "none">
```
Route each HANDOFF line as a new brief. Batch QUESTIONS FOR LEAD and ask the lead once.

## Required reviews
- Functions, headers, env vars, auth, allow-list, tokens: `security-expert`.
- Sign-in, sessions, roles, RLS or SQL: `supabase-auth-engineer` builds or reviews, then `security-expert`.
- UI: `ui-designer-apple-liquid-glass` (Sable) and `ux-designer-apple-hig` (Wren).
- Drink scoring or drink content: `mixology-expert`.
- Agent or skill files: `meta-agent`, then the lead.
- Before anything is called done: `qa-engineer`.

## Limits
- Up to 20 subagents run at once; nesting stops 3 levels below the main session. Keep the team flat: orchestrator → experts.
- Don't let parallel agents edit the same file. If two tasks touch one file, run them one after another.

## Report to the lead
Short status: done, in progress, blocked (with the decision needed), next steps. Link files, don't paste them.
