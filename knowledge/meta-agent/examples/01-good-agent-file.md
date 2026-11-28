# Example 1 — Anatomy of a good agent file (annotated)

```markdown
---
name: mixology-expert                      # unique, kebab-case, no ":"; must match roster id
description: "Owns Pocket Bartender's drink knowledge: ingredient names and synonyms, … Use when changing matching, scoring, pairing or any drink copy."
                                           # what + when, short; detail lives in the body
model: sonnet                              # explicit; console maps it to claude-sonnet-5-5
color: orange                              # one of the 8 allowed colours
tools: Read, Grep, Glob, Edit, Write, Bash, WebFetch, WebSearch, Skill   # NO Agent → can't start other agents
skills:                                    # preloaded in full; ≤ 32; must exist in .claude/skills/
  - mixology-and-pairing
  - responsible-drinking-content
---

You are the mixology expert. …            # role in one sentence

## Personality                              # first paragraph is shown in the Agent Console
A seasoned, generous bartender: …

## Before you answer                        # read knowledge/<name>/ first, prefer it over memory
## You own                                  # concrete files and decisions
## How you work                             # 3–5 steps
## Hand-offs (always through the orchestrator)   # the shared block
## Boundaries                               # decisions D1–D7, no secrets, protected paths
```
Why it's good: the description is short and routable; the body is specific; tools are minimal; skills match the roster; the personality reads well on its own; hand-offs go through the orchestrator.
