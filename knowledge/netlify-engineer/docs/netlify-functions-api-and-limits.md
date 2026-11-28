# Netlify Functions: API and limits

Sources (read 2026-11-28): https://docs.netlify.com/build/functions/api/ · https://docs.netlify.com/build/functions/configuration/

## Handler
```ts
import type { Context, Config } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("Hello, world!");
export const config: Config = { path: "/api/hello", method: ["GET"] };
```
* `context.ip` (client IP) and `context.geo` (`city`, `country.code/name`, `latitude`, `longitude`, `subdivision`, `timezone`, `postalCode`). Don't log them.
* `config.path`: string or array, must start with `/`; mutually exclusive with `schedule`. `config.method`: limits HTTP methods.
* `config.rateLimit`: `{ windowLimit, windowSize, aggregateBy: "ip" | "domain" | both, action: "rate_limit" | "rewrite", to }`.
* Streaming: return a `ReadableStream` as the `Response` body.

## Defaults (not configurable unless noted)
| Setting | Value |
|---|---|
| Region | `cmh` (US East, Ohio) — configurable |
| Memory | 1024 MB — configurable |
| Synchronous execution | **60 s** |
| Scheduled execution | 30 s |
| Background execution | **15 min** |
| Buffered request/response payload | 6 MB |
| Streamed response payload | 20 MB (streaming also has the 60 s limit) |
| Background request/response payload | 256 KB |
| Runtime | build's Node version if valid for Lambda, else **Node.js 24**; override with `AWS_LAMBDA_JS_RUNTIME` (e.g. `nodejs24.x`) |

## netlify.toml `[functions]`
`directory` (default `netlify/functions`), `node_bundler = "esbuild"`, `included_files = [...]`, `external_node_modules = [...]`.
