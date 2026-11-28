# 03 · Architecture: static Netlify site + Netlify Functions

> Researched 2026-11-28. Numbers come from Netlify's docs on that date; **(inference)** marks our design choices.

## 1. Shape of the system

```
 Phone (installed PWA)                       Netlify                                   Third parties
 ┌─────────────────────────┐   HTTPS   ┌──────────────────────────────┐
 │ Static app shell (Vite) │──────────▶│ CDN: /index.html, /assets/*  │
 │  - camera / file input  │           │      /manifest.webmanifest   │
 │  - My bar (IndexedDB)   │           │      /sw.js                  │
 │  - scoring (pure TS)    │           ├──────────────────────────────┤
 │  - service worker cache │  /api/*   │ Netlify Functions (Node 24)  │   ┌──────────────────────┐
 │                         │──────────▶│  drinks     (CocktailDB      │──▶│ thecocktaildb.com    │
 │  /console (super_admin) │           │              proxy + cache)  │   └──────────────────────┘
 └─────────────────────────┘           │  vision     (photo→JSON)     │──▶┌──────────────────────┐
                                       │  console-*  (agents, chat,   │   │ api.anthropic.com    │
                                       │              proposals)      │──▶└──────────────────────┘
                                       │  agent-run-background        │   ┌──────────────────────┐
                                       │  approve    (commit)         │──▶│ api.github.com       │
                                       ├──────────────────────────────┤   └──────────┬───────────┘
                                       │ Netlify Blobs (cache, jobs,  │              │ push to main
                                       │  proposals, rate counters)   │◀─────────────┘ triggers a
                                       └──────────────────────────────┘   new Netlify build/deploy
```

> **D7 (2026-11-28):** the PWA also talks to our Supabase project (sign-in, Google, the `profiles` table), and every function checks the Supabase access token and role. Updated picture: `06-auth-and-roles.md` §2.

Principles:

1. **Static first.** Everything that can run on the phone does (UI, scoring, My bar, offline). Functions exist only to hold secrets, cache, and talk to Claude/GitHub.
2. **No secret ever reaches the browser.** Keys live in Netlify environment variables scoped to **Functions** (see section 4).
3. **Every function is short.** Synchronous work fits in 60 s; anything longer is a background job (see `04-agent-console.md`).
4. **Every function checks who is calling (D7).** First line of every handler: verify the Supabase access token and read the caller's role from `profiles` (`06-auth-and-roles.md` §5). Only the Supabase URL and publishable key are used.

## 2. Netlify limits that shape the design

From "Configuration for functions" (defaults, not configurable unless noted):

| Setting | Value |
|---|---|
| Region | `cmh` (US East, Ohio) — configurable |
| Memory | 1024 MB — configurable |
| **Synchronous execution limit** | **60 s** |
| Scheduled function limit | 30 s |
| **Background function limit** | **15 min** |
| Buffered request/response payload | 6 MB |
| **Streamed response payload** | 20 MB (streaming functions also have the **60 s** limit) |
| Background request/response payload | 256 KB |
| Runtime | Node.js of the build if valid for AWS Lambda, else Node 24; override with `AWS_LAMBDA_JS_RUNTIME` |

Background functions: enabled with `export const config = { background: true }` (or the older `-background` filename suffix), return **`202`** immediately, **no streaming**, and are **retried after 1 min and again after 2 more min** if the invocation errors — so they must be idempotent. Available on credit-based Free, Personal, Pro and Enterprise plans.

Rate limiting (code-based `config.rateLimit`): `windowLimit`, `windowSize` (seconds, default 60, max 180), `aggregateBy: ['ip','domain']`, `action: 'rate_limit'` (HTTP 429) or `'rewrite'`. **Free/Starter/Personal plans get only 2 code-based rules per project; Pro gets 5.** Rate limits for functions cannot be defined in `netlify.toml`.

## 3. Repository layout (proposed)

```
/
├─ index.html, src/                 # Vite + TypeScript app (inference: Preact or vanilla TS; keep bundle small)
│  ├─ lib/cocktaildb.ts             # typed client for /api/drinks
│  ├─ lib/match.ts                  # normalisation + scoring (pure, unit-tested)
│  ├─ lib/measures.ts               # strMeasure → ml parser
│  ├─ pages/console/                # Agent Console UI
│  └─ sw.ts                         # service worker
├─ public/
│  ├─ manifest.webmanifest, icons/, _headers
├─ netlify/functions/
│  ├─ drinks.mts                    # GET  /api/drinks/*          CocktailDB proxy + Blobs cache
│  ├─ vision.mts                    # POST /api/vision            photo → ingredients / dish JSON
│  ├─ console-agents.mts            # GET  /api/console/agents
│  ├─ console-chat.mts              # POST /api/console/chat      streaming, < 60 s
│  ├─ console-jobs.mts              # POST/GET /api/console/jobs  create + poll long jobs
│  ├─ agent-run-background.mts      # background, ≤ 15 min
│  ├─ console-proposals.mts         # GET/POST proposals, approve/reject
│  ├─ catalog-refresh.mts           # scheduled weekly CocktailDB catalogue cache (optional)
│  └─ _shared/                      # auth (Supabase token + role, D7), allowlist, github, claude, blobs helpers
├─ .claude/agents/*.md              # the agent team (read by console-agents via included_files)
├─ docs/                            # this research
├─ tests/                           # unit, function, e2e
└─ netlify.toml
```

### `netlify.toml` (sketch)

```toml
[build]
  command = "npm run build"
  publish = "dist"

[functions]
  directory = "netlify/functions"
  node_bundler = "esbuild"
  included_files = [".claude/agents/*.md"]   # lets console-agents read agent files at runtime

[[redirects]]
  from = "/console/*"
  to = "/index.html"
  status = 200
```

### `public/_headers` (sketch, inference)

```
/*
  Content-Security-Policy: default-src 'self'; img-src 'self' https://www.thecocktaildb.com data: blob:; connect-src 'self' https://<project-ref>.supabase.co; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'
  Referrer-Policy: strict-origin-when-cross-origin
  X-Content-Type-Options: nosniff
  Permissions-Policy: camera=(self), microphone=(), geolocation=()
/manifest.webmanifest
  Content-Type: application/manifest+json
/sw.js
  Cache-Control: no-cache
/console/*
  X-Robots-Tag: noindex
```

Netlify applies `_headers` only to static files, **not** to function responses, so every function sets its own `content-type`, `cache-control` and `x-content-type-options` (see `knowledge/netlify-engineer/`). `connect-src` is deliberately narrow: the browser talks to our own `/api/*` and, since D7, to **our own Supabase project's exact origin** (sign-in); never a wildcard. Anthropic, GitHub and (with a premium key) TheCocktailDB are reached server-side.

## 4. Environment variables

Set in Netlify UI/CLI/API, scope **Functions** only, and mark **"Contains secret values"** (Netlify Secrets Controller). Keys ≤ 255 chars, values ≤ 5,000 chars; values used by functions must fit AWS Lambda's environment limits.

| Name | Used by | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | vision, console-chat, agent-run-background | Read by `new Anthropic()` automatically |
| `GITHUB_TOKEN` | console-proposals (approve) | Fine-grained PAT, this repo only, Contents R/W (see 04) |
| `GITHUB_REPO` | same | `krosales4277-dot/PocketBartender` (not secret) |
| `GITHUB_BRANCH` | same | `main` |
| `SUPABASE_URL` | browser client (as `VITE_SUPABASE_URL`) and every function | Project URL. Not secret. Scope: Builds + Functions (D7) |
| `SUPABASE_PUBLISHABLE_KEY` | browser client (as `VITE_SUPABASE_PUBLISHABLE_KEY`) and every function | Publishable key, public by design. **Never** a secret/service-role key (D7) |
| `INTERNAL_JOB_SECRET` | console-jobs → agent-run-background | Stops outsiders from invoking the background function |
| `COCKTAILDB_API_KEY` | drinks | `1` in dev; premium key in production |
| `DAILY_TOKEN_BUDGET` | console-chat, background | Cost guardrail |

`CONSOLE_PASSWORD_HASH` and `SESSION_SECRET` were removed by D7. Never prefix a secret with a bundler's public prefix (e.g. `VITE_…`) — those are inlined into client JS **(inference, Vite behaviour)**. CI should grep the built `dist/` for `sk-ant-` and `github_pat_` and fail the build if found, plus `sb_secret_` and `service_role` since D7.

## 5. Function patterns

Modern Netlify function signature (Functions API reference):

```ts
// netlify/functions/drinks.mts
import type { Context, Config } from "@netlify/functions";
import { getStore } from "@netlify/blobs";

export default async (req: Request, context: Context) => {
  // D7: every function starts with the shared guard: await authorize(req, env, deps) (06-auth-and-roles.md §5)
  const url = new URL(req.url);
  const id = url.searchParams.get("id");
  if (!id || !/^\d{1,7}$/.test(id)) return new Response("bad id", { status: 400 });

  const cache = getStore("cocktaildb");
  const hit = await cache.get(`lookup:${id}`, { type: "json" });
  if (hit) return Response.json(hit, { headers: { "cache-control": "public, max-age=3600" } });

  const key = process.env.COCKTAILDB_API_KEY ?? "1";
  const r = await fetch(`https://www.thecocktaildb.com/api/json/v1/${key}/lookup.php?i=${id}`);
  if (!r.ok) return new Response("upstream error", { status: 502 });
  const data = await r.json();
  await cache.setJSON(`lookup:${id}`, data, { metadata: { fetchedAt: Date.now() } });
  return Response.json(data);
};

export const config: Config = { path: "/api/drinks/lookup", method: "GET" };
```

Netlify Blobs (`@netlify/blobs`): `getStore(name)` is site-wide and survives deploys; `set/setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew })`, `get(key, { type: 'json'|'text'|…, consistency })`, `list({ prefix })`, `delete(key)`. Default **eventual consistency** (edge-cached, updates visible everywhere within 60 s); pass `consistency: "strong"` for job state and proposals. Store names ≤ 64 bytes, keys ≤ 600 bytes, metadata ≤ 2 KB.

| Store | Keys | Consistency |
|---|---|---|
| `cocktaildb` | `filter:i:<name>`, `lookup:<id>`, `catalog:v1` | eventual |
| `jobs` | `<jobId>` → status, events[] | strong |
| `proposals` | `<proposalId>` → files, base SHA, status | strong |
| `ratelimit` | `<ip|session>:<yyyy-mm-dd>` → counters | strong |

## 6. Claude API usage

Language: TypeScript, official SDK `@anthropic-ai/sdk`, called **only from functions**.

Model defaults (Claude API skill, cached 2026-11-03): `claude-opus-5-5` (1M context, $4 / $20 per MTok in/out). Other current IDs: `claude-sonnet-5-5` ($2 / $10), `claude-haiku-5-5` ($0.10 / $0.50, cheapest), `claude-fable-5-2` (most capable, $8 / $40). The model is a per-call setting; the agent files choose their own (see 04). Choosing a cheaper model for the high-volume vision call is a cost decision for the owner — measure quality on a labelled photo set first (see 05).

API facts that matter for us:

* **Claude Opus 5.5:** thinking is always on (`thinking: {type:"disabled"}` or `budget_tokens` → HTTP 400); control depth with `output_config: { effort: "low"|"medium"|"high"|"xhigh"|"max" }`; default effort is `medium`, so set it explicitly. Use `low` for vision extraction and chat, `high` for code-change jobs **(inference)**.
* **Forced `tool_choice` (`any`/`tool`) returns 400** on Opus 5.5 / Sonnet 5.5. Use `tool_choice: auto` + `strict: true` tools, or **structured outputs** (`output_config.format`) when we just need JSON.
* **Refusals:** check `stop_reason === "refusal"` before reading content. Recommended opt-in server-side fallback: `betas: ["server-side-fallback-2026-07-01"]`, `fallbacks: "default"` on `client.beta.messages.*`.
* **No assistant prefill** on current models.
* **Streaming** emits `message_start`, then per block `content_block_start` / `content_block_delta` (`text_delta`, `input_json_delta`, `thinking_delta`) / `content_block_stop`, then `message_delta`, `message_stop`, plus `ping` and `error` (e.g. `overloaded_error`). Use the SDK's `client.messages.stream(...)` and `finalMessage()`.
* **Prompt caching:** put the stable agent system prompt first with `cache_control: {type:"ephemeral"}`; volatile content after it.
* **Tool use loop:** `stop_reason: "tool_use"` → run tools → send all `tool_result` blocks (with `tool_use_id`, `is_error` when failed) in one user message.

Vision extraction sketch (structured outputs with Zod):

```ts
// netlify/functions/vision.mts (sketch)
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";

const Ingredients = z.object({
  items: z.array(z.object({
    detected: z.string(),
    canonical: z.string(),            // validated server-side against our dictionary
    category: z.enum(["spirit","liqueur","wine","beer","mixer","juice","fruit","herb","syrup","dairy","other"]),
    confidence: z.number(),
  })),
  scene: z.enum(["bar","fridge","pantry","food","other"]),
});

const client = new Anthropic();

export default async (req: Request) => {
  // D7: await authorize(req, env, deps) first (user or super_admin)
  const { imageBase64, mediaType } = await req.json(); // client already resized to ≤1568 px JPEG
  const res = await client.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4000,
    output_config: { effort: "low", format: zodOutputFormat(Ingredients) },
    system: "You identify drink ingredients in photos. Only list items you can see. Map brands to generic TheCocktailDB ingredient names.",
    messages: [{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
      { type: "text", text: "List the drink-making ingredients visible in this photo." },
    ]}],
  });
  if (res.stop_reason === "refusal" || !res.parsed_output) return new Response("could not read photo", { status: 422 });
  return Response.json(res.parsed_output);
};

export const config = { path: "/api/vision", method: "POST",
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] } };
```

## 7. Request flow for "Snap my bar"

1. Phone: capture → resize to ≤ 1568 px long edge, JPEG q≈0.8 (~200–400 KB) → `POST /api/vision`.
2. `vision` returns structured items (≈ 2–6 s **(inference)**), well within 60 s.
3. Phone shows chips; user edits; saves to My bar.
4. Phone calls `/api/drinks/candidates?i=Gin&i=Lime%20juice…` → function fans out to CocktailDB (cached in Blobs) and returns full records for the top ~25.
5. Phone scores and renders (pure TS, works offline on cached data).

## 8. Deploy pipeline

* Netlify site linked to this GitHub repo; production branch `main`. Every push to `main` builds and deploys; PRs get Deploy Previews.
* Build hooks (unique URL, `POST`, optional `trigger_branch`, `trigger_title`) are only needed if we ever deploy without a Git push. Treat the hook URL as a secret **(inference)**.
* Local dev: `netlify dev` runs Vite plus functions and injects env vars **(inference, Netlify CLI)**.

## Sources

* Netlify, Functions configuration (limits table) — https://docs.netlify.com/build/functions/configuration/
* Netlify, Functions API reference (signature, streaming 60 s / 20 MB, `config.path`, `method`, `rateLimit`, `context.ip`, `context.geo`) — https://docs.netlify.com/build/functions/api/
* Netlify, Background Functions — https://docs.netlify.com/build/functions/background-functions/
* Netlify, Rate limiting — https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/
* Netlify, Environment variables — https://docs.netlify.com/build/environment-variables/overview/
* Netlify, Blobs — https://docs.netlify.com/build/data-and-storage/netlify-blobs/
* Netlify, Build hooks — https://docs.netlify.com/build/configure-builds/build-hooks/
* Claude API: streaming — https://platform.claude.com/docs/en/build-with-claude/streaming.md ; tool use — https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview.md ; vision — https://platform.claude.com/docs/en/build-with-claude/vision.md ; models — https://platform.claude.com/docs/en/about-claude/models/overview.md
