# Claude models

Source: https://platform.claude.com/docs/en/about-claude/models/overview.md (read 2026-11-28).

| Model | API ID | Context | Max output | Price in / out per MTok |
|---|---|---|---|---|
| Claude Fable 5.2 | `claude-fable-5-2` | 1M | 128K | $8 / $40 |
| Claude Opus 5.5 | `claude-opus-5-5` | 1M | 128K | $4 / $20 |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | 1M | 128K | $2 / $10 |
| Claude Haiku 5.5 | `claude-haiku-5-5` | 1M | 128K | from $0.10 / from $0.50 |

* "If you're unsure which model to use, start with Claude Opus 5.5 for most workloads." Fable 5.2 is "for demanding reasoning and long-horizon agentic work".
* Models API `GET /v1/models` returns `max_input_tokens`, `max_tokens`, a `capabilities` object, and a `line` field (e.g. `opus`). "Use `line` to group models instead of inferring it from the model's `id`."

## Agent frontmatter → API ID (our mapping)
`opus`, `inherit`, missing → `claude-opus-5-5` · `sonnet` → `claude-sonnet-5-5` · `haiku` → `claude-haiku-5-5` · `fable` → `claude-fable-5-2` · a full `claude-…` ID → used only if it's in our allow-list.
