# ADR 0001: Weather-aware suggestions as an optional, cached, server-side feature

## Status
Proposed (2026-11-28). Needs the lead's decision on whether weather is in scope (open question in `docs/decisions.md`).

## Context
The roster includes an Open-Meteo integration. Weather could nudge suggestions (long, iced drinks on hot days; warming drinks on cold nights). Open-Meteo's free API is for non-commercial use only, with fewer than 10,000 calls per day, and requires CC BY 4.0 attribution. Using it needs the person's location, which is personal data. Our architecture is a static PWA plus Netlify Functions with no other servers (D1), on the Netlify Free plan with only two rate-limit rules, both already allocated (D3). Pocket Bartender must work fully without weather.

## Decision
We will add weather as an **opt-in** setting, off by default. When it is on, the browser asks for an approximate location once and sends coordinates rounded to two decimals to a new function, `GET /api/weather`. The function calls Open-Meteo's forecast endpoint with `current=apparent_temperature,weather_code,precipitation&timezone=auto`, caches the result in Netlify Blobs per rounded location and hour, and returns only a small trait (`hot`, `warm`, `mild`, `cold`, `rainy`). The browser never calls Open-Meteo directly. Weather adds a small bonus to the ranking and never filters drinks out. Attribution appears wherever the trait is shown.

## Consequences
* Positive: no new servers; cached calls stay far below the free limits; coordinates never stored; app unchanged when off.
* Negative: the free tier forbids commercial use, so a commercial launch needs a paid Open-Meteo plan or removing the feature; `/api/weather` has no Netlify rate-limit rule (both used), so it relies on Blobs per-IP counters and caching.
* Neutral: one more function and Blobs store (`weather`) to maintain; contract `WeatherTrait` added to `src/shared/contracts/`.
