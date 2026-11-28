---
name: claude-api-in-functions
description: "Call the Claude API from Pocket Bartender's Netlify Functions with @anthropic-ai/sdk: model IDs, effort, vision input, structured outputs, streaming, tool-use loops, refusals, prompt caching, budgets. Use when writing or reviewing any Claude call."
metadata:
  roster-id: S17
  owner: agent-console-engineer
---

# Claude API in Netlify Functions

For full, current reference use the bundled `/claude-api` skill and https://platform.claude.com/docs. Project rules:

- SDK: `@anthropic-ai/sdk`, `new Anthropic()` reads `ANTHROPIC_API_KEY`. Only in functions. Verified with SDK 1.14.0: it sends the key as `authorization: Bearer …`, sends `anthropic-version: 2026-10-21`, and honours `ANTHROPIC_BASE_URL` if set. Working examples: `knowledge/agent-console-engineer/examples/`.
- Models (as of 2026-11): `claude-opus-5-5` default; `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`. Agent frontmatter maps `opus|inherit`→opus-5-5, `sonnet`→sonnet-5-5, `haiku`→haiku-5-5, `fable`→fable-5-2. Changing the model for a route is the lead's call.
- Opus 5.5: thinking is always on; don't send `thinking: disabled` or `budget_tokens` (400). Set `output_config.effort` explicitly (default is `medium`): `low` for vision and chat, `high` for code-change jobs.
- No assistant prefill. No forced `tool_choice` (`any`/`tool` → 400): use `auto` + `strict: true` tools, or structured outputs.
- Structured output: `client.messages.parse({ output_config: { format: zodOutputFormat(Schema) } })`; check `parsed_output` is not null.
- Always check `stop_reason` before using content: `refusal` (show a friendly message; optional server-side fallback with beta `server-side-fallback-2026-07-01` + `fallbacks: "default"`), `max_tokens`, `tool_use`.
- Vision: base64 JPEG/PNG/WebP, ≤ 1568 px long edge (client resizes), tokens ≈ ⌈w/28⌉·⌈h/28⌉. Claude won't identify people.
- Streaming: `client.messages.stream(...)`; events `message_start`, `content_block_start/delta/stop` (`text_delta`, `input_json_delta`, `thinking_delta`), `message_delta`, `message_stop`, `ping`, `error`. Re-emit a simple SSE format to the browser. Stop by ~50 s (Netlify 60 s limit).
- Tool loop: on `tool_use`, run tools, return **all** `tool_result` blocks in one user message (`is_error: true` on failure). With streaming and big tool inputs set `eager_input_streaming: true` and validate the parsed input with Zod before running the tool.
- Prompt caching: system prompt first with `cache_control: { type: "ephemeral" }`; volatile content after.
- Budgets: bounded `max_tokens`; count `usage` tokens into the daily Blobs budget; SDK retries (2) are fine but must finish before the function limit.
- Never put secrets, env values or raw photos in logs.
