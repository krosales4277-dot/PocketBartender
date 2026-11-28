---
name: architecture-and-contracts
description: "Pocket Bartender's architecture: static PWA front end, Netlify Functions, Netlify Blobs, no other servers; module boundaries and typed contracts between browser and Functions. Use when designing a feature, adding an endpoint or changing data flow."
metadata:
  roster-id: S05
  owner: software-architect
---

# Architecture and contracts

Decision D1: static front end + Netlify Functions + Netlify Blobs. **No other servers, databases or hosts.** Details: `docs/03-architecture-netlify.md`.

## Boundaries
- Browser: UI, scoring (`src/lib/match.ts`), measures parsing, "My bar" in IndexedDB, service worker. Works offline on cached data.
- Functions (`netlify/functions/*.mts`): hold secrets and talk to Claude, GitHub, TheCocktailDB. Thin: validate → call → shape response.
- Blobs: caches, job state, proposals, counters. No user accounts in Blobs.
- Supabase (D7, the one external service besides the APIs): Auth (accounts, Google) and `public.profiles` (role). Every function verifies the token and reads the role (skill `supabase-jwt-in-functions`).
- External articles are links, never proxied (D5).

## Contracts
- Every endpoint has a Zod schema for request and response in `src/shared/contracts/`, imported by both sides.
- Routes under `/api/*` via `config.path`. Errors: `{ error: { code, message } }` with correct HTTP status; never leak upstream details.
- Version breaking changes (`/api/v2/...`) rather than changing a shape in place; the installed PWA may run old code.

## Constraints to design around
- 60 s for sync and streaming functions; 15 min background (no streaming, 256 KB payload, retried on error); 6 MB buffered payload.
- Free plan: 2 rate-limit rules: `/api/vision`, and (proposed, D7) `/api/drinks/*`.
- The browser connects only to its own origin and our exact Supabase origin (`connect-src 'self' https://<project-ref>.supabase.co`).

## Record decisions
New or changed architecture → ADR in `docs/adr/`, reviewed by `security-expert` and `netlify-engineer`.
