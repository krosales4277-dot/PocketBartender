# Claude streaming

Source: https://platform.claude.com/docs/en/build-with-claude/streaming.md (read 2026-11-28).

Event order:
1. `message_start`
2. per content block: `content_block_start`, any number of `content_block_delta` (`text_delta`, `input_json_delta`, `thinking_delta`), `content_block_stop`
3. one or more `message_delta` (carries `stop_reason` and final `usage`)
4. `message_stop`

Plus `ping` events at any time and `error` events, e.g.
```
event: error
data: {"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}
```
"For requests with large `max_tokens` values, the SDK requires streaming to avoid HTTP timeouts." In TypeScript: `client.messages.stream({...})`, listen with `.on("text", ...)`, and `await stream.finalMessage()` for the complete message.

## In a Netlify Function
* Streaming functions have a **60 s** limit and **20 MB** response cap (Netlify Functions API docs). Stop reading at ~50 s and tell the browser to send "continue".
* Re-emit a small, stable event format to the browser (`text`, `tool`, `done`, `error`) instead of forwarding Anthropic's raw events. See `../examples/01-streaming-chat/`.
