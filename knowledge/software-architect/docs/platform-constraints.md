# Platform constraints every design must fit

Sources (read 2026-11-28): https://docs.netlify.com/build/functions/configuration/ · https://docs.netlify.com/build/functions/api/ · https://docs.netlify.com/build/functions/background-functions/ · https://docs.netlify.com/manage/routing/headers/ · https://docs.netlify.com/build/functions/environment-variables/ · https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/ · details in `../../netlify-engineer/docs/`.

| Constraint | Value | Design consequence |
|---|---|---|
| Sync function time | 60 s | Every request/response endpoint finishes well under 60 s |
| Streaming | 60 s, 20 MB | Chat streams in turns, "continue" after ~50 s |
| Background function | 15 min, 202, no streaming, 256 KB payload, retried after 1 + 2 min | Long jobs: pass ids, store state in Blobs, idempotent |
| Buffered payload | 6 MB | Photos resized on device (≤ 1568 px JPEG) |
| Env vars | ≤ 4 KB total for functions (Lambda mode); change needs redeploy | Few, short secrets |
| `_headers` | Static files only, **not** function responses | Functions set their own headers |
| Rate-limit rules | 2 on Free plan (D3) | `/api/vision` + one more: `/api/console/login` is gone (D7); proposed `/api/drinks/*` |
| Blobs | eventual (≤ 60 s) by default; strong on request | Strong for jobs/proposals/counters |
| Decision D1 (changed by D7) | static + Functions + Blobs, no servers of our own; Supabase Auth + `profiles` is the one external auth/DB service | No other databases, queues or VMs; every function checks the Supabase token + role |
