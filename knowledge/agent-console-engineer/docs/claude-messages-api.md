# Claude Messages API

Sources (read 2026-11-28): https://platform.claude.com/docs/en/api/messages/create.md · https://platform.claude.com/docs/en/build-with-claude/vision.md · project skill `claude-api-in-functions`.

* `POST https://api.anthropic.com/v1/messages`. Headers: the API key, `anthropic-version` (the docs' curl example uses `2026-10-21`), `content-type: application/json`. Use the SDK (`@anthropic-ai/sdk`), not raw fetch.
* Verified 2026-11-28 with `@anthropic-ai/sdk` 1.14.0 (see `../examples/01-streaming-chat/prove.ts`): the SDK reads `ANTHROPIC_API_KEY`, sends it as `authorization: Bearer <key>`, and sends `anthropic-version: 2026-10-21`. It also honours `ANTHROPIC_BASE_URL` if set, so never set that variable on Netlify.
* Required body: `model`, `max_tokens`, `messages`. Optional: `system`, `stream`, `tools`, `tool_choice`, `output_config` (`effort`, `format`), `thinking`, `metadata`, `stop_sequences`, `cache_control`.
* Content block types in messages: `text`, `image`, `tool_use`, `tool_result` (also `document`).
* Response: `id`, `type: "message"`, `role: "assistant"`, `content[]`, `model`, `stop_reason`, `stop_details`, `usage` (`input_tokens`, `output_tokens`, `cache_creation_input_tokens`, `cache_read_input_tokens`).
* `stop_reason` values: `end_turn`, `max_tokens`, `stop_sequence`, `tool_use`, `pause_turn`, `refusal`, `model_context_window_exceeded`. **Check it before reading content.** `stop_details` is only filled for `refusal` (category + explanation).
* Vision: JPEG/PNG/GIF/WebP; ≤ 8000×8000 px and 10 MB base64 on the Claude API; standard tier long edge ≤ 1,568 px; tokens ≈ ⌈w/28⌉·⌈h/28⌉; Claude won't name people in images.
* Current-model rules (from the bundled `/claude-api` skill, 2026-11): no assistant prefill; on Claude Opus 5.5 thinking is always on (don't send `thinking: {type:"disabled"}` or `budget_tokens`), control depth with `output_config.effort` (default `medium` on Opus 5.5, so set it).
