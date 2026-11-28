# Claude Code skills

Source: https://code.claude.com/docs/en/skills (read 2026-11-28).

* Project skill: `.claude/skills/<skill-name>/SKILL.md`. Frontmatter only read if `---` is on line 1; unparseable YAML → skill loads with no fields.
* Fields (all optional; `description` recommended): `name`, `description`, `when_to_use`, `argument-hint`, `arguments`, `disable-model-invocation`, `user-invocable`, `allowed-tools`, `disallowed-tools`, `model`, `effort`, `context: fork`, `agent`, `background`, `hooks`, `paths`, `shell`, `metadata` (free-form map, ignored by Claude Code), `license`, `compatibility`. Unknown fields are ignored without error.
* `description` + `when_to_use` are truncated at **1,536 characters** in the listing; put the key use case first.
* `disable-model-invocation: true` also "prevents the skill from being preloaded into subagents".
* Name clashes: a project skill with the same name as a **bundled** skill replaces it (e.g. a project `claude-api` would replace `/claude-api`). Names `ship`, `ship-local`, `steward`, `synced`, `anthropic-skills*` are reserved.
* "Keep the body itself concise. Once a skill loads, its content stays in context across turns, so every line is a recurring token cost."
* Supporting files can sit next to `SKILL.md` and be linked from it.
* For upload to claude.ai or the Skills API only `name`, `description`, `license`, `compatibility`, `metadata`, `allowed-tools` are allowed.
