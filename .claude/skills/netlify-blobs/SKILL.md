---
name: netlify-blobs
description: "Use Netlify Blobs in Pocket Bartender for caches, job state, proposals and rate counters: stores, keys, consistency, conditional writes. Use when reading or writing Blobs from a function."
metadata:
  roster-id: S10
  owner: netlify-engineer
---

# Netlify Blobs

```ts
import { getStore } from "@netlify/blobs";
const store = getStore("jobs");
await store.setJSON(key, value, { metadata, onlyIfNew: true });
const v = await store.get(key, { type: "json", consistency: "strong" });
```
- `getStore(name)` is site-wide and survives deploys. Names ≤ 64 bytes, keys ≤ 600 bytes, metadata ≤ 2 KB.
- Default consistency is **eventual** (changes reach all edges within 60 s). Use `consistency: "strong"` for anything read right after writing: jobs, proposals, counters, login lockouts.
- Conditional writes: `onlyIfNew` (create once, idempotent retries) and `onlyIfMatch: etag` (state transitions like pending → approving, so Approve can't double-commit). Use `getWithMetadata` to get the etag.

| Store | Keys | Consistency |
|---|---|---|
| `cocktaildb` | `filter:i:<name>`, `lookup:<id>`, `catalog:v1` | eventual |
| `weather` | `wx:<lat2>:<lon2>:<hour>` | eventual |
| `jobs` | `<jobId>` | strong |
| `proposals` | `<proposalId>` | strong |
| `ratelimit` | `<scope>:<id>:<yyyy-mm-dd>` | strong |

- Never store secrets, passwords, photos or precise locations.
- Use `list({ prefix })` for admin views; delete old jobs/proposals after 30 days (scheduled function).
