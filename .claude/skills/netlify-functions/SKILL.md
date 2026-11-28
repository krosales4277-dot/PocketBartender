---
name: netlify-functions
description: "Write Netlify Functions for Pocket Bartender: modern (req, context) API, config.path/method/rateLimit, time and payload limits, streaming responses and background functions. Use when creating or changing anything in netlify/functions/."
metadata:
  roster-id: S08
  owner: netlify-engineer
---

# Netlify Functions

```ts
import type { Context, Config } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("ok");
export const config: Config = { path: "/api/thing", method: ["GET"] };
```
- Files: `netlify/functions/<name>.mts`. Shared helpers in `netlify/functions/_shared/`.
- Env vars: `process.env.NAME` (Functions scope only).
- `context.ip`, `context.geo` available; don't log them.

## Limits (defaults, not configurable)
| | |
|---|---|
| Sync execution | 60 s |
| Streaming | 60 s, 20 MB response |
| Background | 15 min, returns 202, no streaming, 256 KB payload |
| Scheduled | 30 s |
| Buffered request/response | 6 MB |
| Memory | 1024 MB (configurable) |

- Streaming: return `new Response(readableStream, { headers: { "content-type": "text/event-stream" } })`. Stop work at ~50 s and tell the client to continue.
- Background: `export const config = { background: true }`. Retried after 1 min and 2 min on error → make it idempotent (check job state first, use `onlyIfNew`).
- Rate limits: `config.rateLimit = { windowLimit, windowSize (≤180 s), aggregateBy: ["ip","domain"], action: "rate_limit" }`. Free plan = 2 rules total: `vision`, and (proposed, D7) `drinks`. `auth-login` no longer exists.
- Every function: first `authorize(req)` (Supabase token + role, skill `supabase-jwt-in-functions`, D7); validate input with Zod, set timeouts on outbound `fetch` (AbortSignal.timeout), return generic errors.
- **`_headers` do not apply to function responses** (Netlify docs): set `content-type`, `cache-control: no-store` (for private data) and `x-content-type-options: nosniff` in the function itself. Example: `knowledge/netlify-engineer/examples/01-function-with-config.ts`.
