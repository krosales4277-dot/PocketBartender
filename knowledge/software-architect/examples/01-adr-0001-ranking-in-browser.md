# ADR 0001: Drink ranking runs in the browser, not in a function

## Status
Example (2026-11-28). Shows the shape of a good ADR; the real ADRs live in `docs/adr/`.

## Context
Pocket Bartender ranks drinks the person can make from what's in "My bar". The inputs are the bar (stored on the phone in IndexedDB) and full recipe records from TheCocktailDB, which `/api/drinks` already returns and the service worker caches. Ranking is deterministic code (coverage, missing items, substitutions, IBA, balance) with no secrets. Netlify Functions have a 60 s limit and count against the Free plan's usage (D3). The app must keep working offline on cached recipes.

## Decision
We will run normalisation and scoring in the browser, in a pure TypeScript module (`src/lib/match.ts`) with no network or DOM access. Functions only fetch and cache recipe data; they never rank. The scoring weights live in that module and are owned by `mixology-expert`.

## Consequences
* Positive: ranking works offline; no function invocation per re-rank (cheaper on the Free plan); the module is trivially unit-tested on recorded recipes.
* Negative: the scoring code ships in the bundle, so anyone can read the weights (acceptable: they are not secret); a weight change needs a deploy and the installed PWA may run old weights until it updates.
* Neutral: the `/api/drinks` contract must return full recipe records, not summaries, so the browser has everything it needs to score.
