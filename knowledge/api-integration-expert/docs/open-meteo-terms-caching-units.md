# Open-Meteo: terms, limits, units and caching

Sources: https://open-meteo.com/en/terms, https://open-meteo.com/en/docs (read 2026-11-28).

## Terms
* "You may only use the free API services for **non-commercial purposes**." No API key is needed for the free API.
* Free limits: "less than **10'000** API calls per day, **5'000** per hour and **600** per minute."
* Licence: "You accept to the **CC-BY 4.0** licence". Show attribution such as "Weather data by Open-Meteo.com" with a link, wherever weather appears.
* Commercial use: paid API plans (Standard / Professional / Enterprise) with an `apikey` and a `customer-` host prefix. Pocket Bartender must raise this with the lead before any commercial launch.

## Units we standardise on
Request defaults (°C, km/h, mm) and convert in the UI if the user prefers imperial. Always read the unit from `current_units` / `hourly_units` instead of assuming it.

## Caching plan for our `/api/weather` function (inference, based on the limits above)
* Round coordinates to 2 decimals (≈1.1 km) before calling: it improves cache hits and protects privacy.
* Key: `wx:<lat>:<lon>:<YYYY-MM-DDTHH>` (UTC hour). TTL ≈ 60 min; forecasts update at most hourly for most models.
* Store in Netlify Blobs store `weather` (eventual consistency is fine).
* One request per user action at most; never poll.
* On upstream error or 429: return "no weather" and let the app work without it.

## Fields we actually use
`current.temperature_2m`, `current.apparent_temperature`, `current.relative_humidity_2m`, `current.precipitation`, `current.weather_code`, `current.is_day`, plus `utc_offset_seconds` and `timezone`. Optional: `hourly.precipitation_probability` for "rain later".
