---
name: open-meteo
description: "Use the Open-Meteo weather API in Pocket Bartender for optional weather-aware drink suggestions: queries, caching, rate limits, non-commercial terms, CC BY 4.0 attribution and location privacy. Use when working on anything weather-related."
metadata:
  roster-id: S13
  owner: api-integration-expert
---

# Open-Meteo

Status: **optional feature**, not yet confirmed in scope (see `docs/decisions.md`, still open). Build it behind a setting that is off by default.

## Terms (open-meteo.com/en/terms, read 2026-11-28)
- The free API needs no key but is for **non-commercial use only**.
- Limits: fewer than **10,000 calls/day, 5,000/hour, 600/minute**.
- Data is **CC BY 4.0**: show "Weather data by Open-Meteo.com" with a link wherever weather is used.
- Commercial use needs a paid API plan (Standard / Professional / Enterprise). Flag this to the lead before any commercial launch.

## Integration
- Call from a function (`/api/weather`), not the browser, so we can cache and stay under limits.
- Forecast endpoint: `https://api.open-meteo.com/v1/forecast?latitude=..&longitude=..&current=temperature_2m,relative_humidity_2m,weather_code&timezone=auto`. Confirm parameter names against https://open-meteo.com/en/docs before coding.
- Round coordinates to 2 decimals (~1 km) before calling and caching; cache key `wx:<lat>:<lon>:<hour>` for 30–60 min in Blobs.
- Validate with Zod; on failure the app simply shows no weather hint.

## Privacy
- Ask for location only when the user turns the feature on (`navigator.geolocation`, one-shot, low accuracy). Allow a typed city instead.
- Never store or log coordinates beyond the rounded cache key.

## Use in suggestions
Map to traits, not recipes: hot (> 27 °C) → long, iced, citrusy, lower ABV; cold (< 10 °C) → warm/spirit-forward/coffee; rainy → comforting. `mixology-expert` owns the rules.
