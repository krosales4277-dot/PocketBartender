---
name: netlify-platform
description: "Configure and operate the Pocket Bartender Netlify site: netlify.toml, _headers, _redirects, builds, continuous deployment from main, Deploy Previews, rollbacks, netlify dev. Use when changing site config, builds or deploys."
metadata:
  roster-id: S09
  owner: netlify-engineer
---

# Netlify platform

- Site linked to GitHub `krosales4277-dot/PocketBartender`; production branch `main`. Every push to `main` deploys (this is how Approve redeploys, D4).
- Plan: **Free** (D3). No site Password Protection; 2 rate-limit rules; watch build minutes and function usage monthly.
- `netlify.toml`: `[build] command = "npm run build"`, `publish = "dist"`; `[functions] directory = "netlify/functions"`, `node_bundler = "esbuild"`, `included_files = [".claude/agents/*.md"]`; SPA redirect for `/console/*`.
- `public/_headers`: CSP (`connect-src 'self' https://<project-ref>.supabase.co`, exact origin written from `SUPABASE_URL` at build, D7; `img-src 'self' https://www.thecocktaildb.com data: blob:`), `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy`, `Permissions-Policy: camera=(self)`, manifest MIME `application/manifest+json`, `sw.js` `Cache-Control: no-cache`, `X-Robots-Tag: noindex` on `/console/*`.
- Node runtime: the build's Node version if valid for Lambda, else Node 24; pin with `AWS_LAMBDA_JS_RUNTIME` if needed.
- Local: `netlify dev` (Vite + functions + env vars).
- Rollback: Deploys → pick last good deploy → "Publish deploy", then a revert commit on `main` so Git matches.
- Build hooks aren't needed (Git push deploys). If ever created, the URL is a secret.
- `netlify.toml`, `_headers`, `_redirects` are not editable from the Agent Console.
