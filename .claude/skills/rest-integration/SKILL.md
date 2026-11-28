---
name: rest-integration
description: "Integrate third-party REST APIs into Pocket Bartender's Netlify Functions: timeouts, retries, caching in Blobs, response validation, recorded fixtures, drift detection. Use when calling any external HTTP API from a function."
metadata:
  roster-id: S12
  owner: api-integration-expert
---

# REST integration

- Call external APIs **only from functions**; the browser only calls `/api/*` and our Supabase project for sign-in (CSP `connect-src`, D7).
- Every `fetch`: `signal: AbortSignal.timeout(8000)`, explicit `Accept`, a generic `User-Agent` like `PocketBartender/1.0` (no personal data).
- Retries: at most 2, only for network errors, 429 and 5xx, with jittered backoff; respect `Retry-After`. Never retry 4xx.
- Validate every response with Zod. Unknown shape → log a short warning, return a 502 with a generic message.
- Cache in Netlify Blobs (see `netlify-blobs`) with a TTL suited to the data; include the upstream key version in the cache key.
- Normalise upstream data into our own types right away; the rest of the app never sees raw upstream fields.
- Fixtures: save real responses under `tests/fixtures/<api>/` and use them in tests; no live calls in CI. A nightly non-blocking smoke test catches schema drift.
- Keep upstream API keys server-side, even "harmless" ones.
- Respect each provider's terms, attribution and rate limits (see `thecocktaildb`).
- Outbound links to articles are not integrations: link out, don't fetch (D5).
