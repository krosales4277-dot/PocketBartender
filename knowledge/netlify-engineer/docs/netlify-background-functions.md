# Netlify Background Functions

Source: https://docs.netlify.com/build/functions/background-functions/ (read 2026-11-28).

* Enable with `export const config = { background: true }` (or the older `-background` file-name suffix, e.g. `hello-background.mts`).
* Time limit **15 minutes**. The caller immediately gets **HTTP 202**; the function keeps running.
* Available on credit-based Free, Personal and Pro plans, and Enterprise.
* **Retries:** "If function invocation returns an error, a retry happens after one minute. If it fails again, another retry happens two minutes later." → handlers must be **idempotent**.
* "Background functions don't support response streaming because they don't return responses." Report results somewhere else (we use Netlify Blobs job records the browser polls).
* Payload limit 256 KB (configuration docs) → pass a job id, not the task.

## Project status (2026-11-29)
Pocket Bartender v1 uses **no** background functions (D8 follow-up): console work is streamed chat plus `propose_change`. This note is reference for a v1.1 revisit. Build-time safety instead comes from the sandboxed `npm test` and the last-step tree-clean guard (`docs/runbooks/build-sandbox.md`, ADR 0003).
