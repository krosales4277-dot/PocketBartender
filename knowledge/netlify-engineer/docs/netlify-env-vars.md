# Netlify environment variables

Sources (read 2026-11-28): https://docs.netlify.com/build/environment-variables/overview/ · https://docs.netlify.com/build/functions/environment-variables/

* Set via Netlify UI, CLI or API (or `netlify.toml` for non-secrets). Keys ≤ 255 characters; values ≤ 5,000 characters.
* Scopes: **Builds**, **Functions** (functions, edge functions, Netlify Server), **Runtime** (forms, signed proxy redirects), **Post processing** (snippet injection). Secrets for functions: scope **Functions only**.
* Contexts: Production, Deploy Previews, Branch deploys (with per-branch values), Preview server, Local development (CLI).
* Mark values **Contains secret values** for Secrets Controller protections.
* In functions read them as `process.env.NAME`. Netlify-provided variables available to functions at runtime: `URL`, `SITE_NAME`, `SITE_ID`.
* **Changes need a new deploy**: "Environment variables are applied based on the values set at the time of deployment. To apply updated environment variable values, create a new deploy." (Rotation runbook: change value → trigger deploy → verify.)
* In Lambda compatibility mode, AWS limits apply: **all function env vars together ≤ 4 KB**. Keep values short (our scrypt hash string is ~130 chars).
