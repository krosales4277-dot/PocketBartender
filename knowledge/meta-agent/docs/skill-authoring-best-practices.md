# Agent Skills authoring best practices (notes)

Source: https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices.md (read 2026-11-28).

* "The context window is a public good." Assume Claude is smart; only add what it doesn't know; challenge every line.
* Match degrees of freedom to fragility: free text for judgment tasks; parameterised scripts for medium; exact scripts for fragile operations (our allow-list, commits).
* `name`: lowercase letters, numbers, hyphens, ≤ 64 chars; gerund form is suggested (we use noun-phrase names; fine, but stay consistent).
* `description`: third person, says what it does **and when to use it**, ≤ 1,024 chars (spec limit; Claude Code truncates at 1,536).
* Progressive disclosure: `SKILL.md` under 500 lines; reference files one level deep.
* No time-sensitive statements without a date; keep an "old patterns" section if history matters.
* One term per concept, used consistently.
* Build evaluations first; test with every model the skill will run on (Haiku, Sonnet, Opus).
