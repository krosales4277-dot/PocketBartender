# Claude Code subagent files

Source: https://code.claude.com/docs/en/sub-agents (read 2026-11-28).

* Project agents: `.claude/agents/*.md` (scanned recursively; identity comes only from `name`). User agents: `~/.claude/agents/`. Nearest `.claude/agents/` wins on name clashes.
* YAML frontmatter on line 1, then the body = system prompt. "Subagents receive this system prompt plus basic environment details like the working directory, not the Claude Code system prompt."
* Fields: `name` (required, ≤ 256 chars, no `:`, can't start with `-`), `description` (required), `tools`, `disallowedTools`, `model` (`sonnet`, `opus`, `haiku`, `fable`, full ID, `inherit`), `permissionMode`, `maxTurns`, `autoCompactWindow`, `skills`, `mcpServers`, `hooks`, `memory`, `background`, `omitClaudeMd`, `effort`, `isolation: worktree`, `color` (`red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan`), `initialPrompt`, `experimental`.
* **Files are skipped silently** (debug log only) when: no `name`; `---` not on line 1; `name` starts with `-`, contains `:` or is > 256 chars; `name` without `description`; YAML doesn't parse. Check with `claude plugin validate .claude/agents`.
* `skills`: "The full content of each listed skill is injected into the subagent's context at startup, up to the first 32 distinct names." Skills with `disable-model-invocation: true` can't be preloaded. Missing skills are skipped with a debug-log warning.
* `tools`: comma string or YAML list; omitting `Agent` means the agent can't start subagents. `Agent(a, b)` allow-lists only work for the main-thread agent (`claude --agent`).
* Docs tip: "Trim the description fields of your subagents, and move detail into each subagent's system prompt, which only loads when that subagent runs."
