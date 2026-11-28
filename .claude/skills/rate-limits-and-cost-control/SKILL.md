---
name: rate-limits-and-cost-control
description: "Keep Pocket Bartender within limits and budget on the Netlify Free plan: the two rate-limit rules, Blobs counters, daily Claude token budget, max_tokens, upstream quotas (TheCocktailDB). Use when adding an endpoint that costs money or calls a third party."
metadata:
  roster-id: S28
  owner: security-expert
---

# Rate limits and cost control

- Netlify Free plan (D3) = **2** code-based rate-limit rules:
  1. `/api/vision`: `{ windowLimit: 10, windowSize: 60, aggregateBy: ["ip","domain"] }`.
  2. ~~`/api/console/login`~~ removed by D7 (sign-in is at Supabase). **Proposed, lead to confirm:** `/api/drinks/*`: `{ windowLimit: 60, windowSize: 60, aggregateBy: ["ip","domain"] }` (any signed-up account can call it, and it spends TheCocktailDB quota).
  No other function may add a `rateLimit` without the lead upgrading the plan.
- Everything else uses Blobs counters (`ratelimit` store, strong consistency): per-IP-per-day for public endpoints (`/api/drinks`), per-user-per-day (`sub`) for console chat, jobs and proposals (super_admin only, D7). Requests without a valid Supabase token are refused before any paid call.
- Claude budget: `DAILY_TOKEN_BUDGET` across all routes; add `usage.input_tokens + usage.output_tokens` after each call; refuse politely when over. Bounded `max_tokens` per route. Set a spend limit on the Anthropic workspace too.
- Upstream quotas: cache TheCocktailDB in Blobs (summaries 24 h, recipes 7 days).
- Return 429 with a friendly message and `Retry-After`.
- `netlify-engineer` reviews Netlify usage monthly; upgrading the plan is the lead's decision.
