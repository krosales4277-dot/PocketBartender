# Claude tool use

Sources (read 2026-11-28): https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview.md · https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools.md · https://platform.claude.com/docs/en/agents-and-tools/tool-use/handle-tool-calls.md

## Defining tools
* `name` must match `^[a-zA-Z0-9_-]{1,128}$`; `description`; `input_schema` (JSON Schema); optional `input_examples`, `strict`, `cache_control`.
* "**Provide extremely detailed descriptions.** This is by far the most important factor in tool performance." Say what it does, when to use it and when not, what each parameter means, caveats. "Aim for at least 3–4 sentences for each tool description."
* `strict: true` guarantees inputs match the schema (schema needs `additionalProperties: false` and `required`).

## tool_choice
`auto` (default with tools), `any`, `tool`, `none`. **On Claude Opus 5.5, Sonnet 5.5, Fable 5.1/5.2 and Mythos 5.1/5.2, `any` and `tool` return a 400.** Use `auto` + strict tools (and prompting), or structured outputs for fixed JSON.

## The loop
* Claude replies with `stop_reason: "tool_use"` and `tool_use` blocks `{ id, name, input }`.
* You run each tool and send **one** `user` message containing one `tool_result` per `tool_use`: `{ type: "tool_result", tool_use_id, content, is_error? }`.
* "Tool result blocks must immediately follow their corresponding tool use blocks in the message history." "In the user message containing tool results, the `tool_result` blocks must come FIRST in the content array. Any text must come AFTER all tool results."
* Errors: `is_error: true` with an instructive message ("what went wrong and what Claude should try next").
* Pricing: tool definitions, `tool_use` and `tool_result` blocks all count as input/output tokens, plus a small automatic tool system prompt.

## Our tools in the console
`read_file(path)`, `list_files(prefix)`, `propose_change({summary, files[]})`. All run **inside our function**; `propose_change` only stores a proposal. See `../examples/02-tool-loop/`.
