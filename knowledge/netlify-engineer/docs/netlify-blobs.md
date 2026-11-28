# Netlify Blobs

Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (read 2026-11-28).

```ts
import { getStore } from "@netlify/blobs";
const store = getStore("jobs");                                   // site-wide, survives deploys
await store.set(key, value, { metadata, onlyIfMatch, onlyIfNew });
await store.setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew });
const v = await store.get(key, { consistency: "strong", type: "json" }); // type: arrayBuffer|blob|json|stream|text
const { blobs } = await store.list({ prefix });                   // [{ etag, key }]
await store.delete(key);
```
* `set` resolves to `{ modified }` — with `onlyIfNew: true`, `modified` is `false` if the key already existed (docs example).
* **Eventual** consistency (default): stored in one region, cached at the edge; updates/deletes reach all edges within **60 s**. **Strong**: "Updates and deletions become immediately available to all readers", slower reads. Netlify CLI always uses strong.
* Site-wide stores (`getStore`) default to `us-east-2`; deploy-specific stores (`getDeployStore`) are scoped to one deploy (build plugins must use these).
* Limits: store name ≤ 64 bytes, key ≤ 600 bytes, object ≤ 5 GB, metadata ≤ 2 KB. Read metadata with `getWithMetadata` / `getMetadata`.
