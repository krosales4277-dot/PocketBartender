# Open-Meteo Marine Weather API: reference notes

Source: https://open-meteo.com/en/docs/marine-weather-api (read 2026-11-28).

## Endpoint
`GET https://marine-api.open-meteo.com/v1/marine` (note the different host from the forecast API). "Hourly wave forecasts at 5 km resolution"; JSON hourly forecast, time starts at 0:00 today.

## Parameters
Same conventions as the forecast API: `latitude`, `longitude` (required), `current`, `hourly`, `daily` (needs `timezone`), `timezone` (default `GMT`, `auto` supported), `timeformat`, `past_days` (0–92), `forecast_hours` / `past_hours`, `start_date` / `end_date`, `apikey` (commercial).
* `forecast_days`: the parameter table says "Integer (0-8), default 5" while its description says "Per default, 7 days are returned. Up to 8 days". The page contradicts itself, so **always send `forecast_days` explicitly**.
* `length_unit`: `metric` (default) or `imperial`.
* `cell_selection`: default `sea` here (the forecast API defaults to `land`).

## Variables
| Variable | Unit | Meaning |
|---|---|---|
| `wave_height`, `wind_wave_height`, `swell_wave_height` (+ secondary/tertiary swell) | m | Significant height of mean, wind and swell waves |
| `wave_direction` (+ wind/swell variants) | ° | Direction the waves come **from** (0° = from north) |
| `wave_period` (+ variants) | s | Period between waves |
| `wind_wave_peak_period`, `swell_wave_peak_period` | s | Peak period |
| `sea_surface_temperature` | °C | Near the surface |
| `ocean_current_velocity` | km/h (mph, m/s, kn) | Includes waves and tides |
| `ocean_current_direction` | ° | Direction the current is **heading to** (opposite convention to waves) |
| `sea_level_height_msl` | m | Includes tides; datum is global mean sea level |

Daily: `wave_height_max`, `wave_direction_dominant`, `wave_period_max` (+ wind/swell variants).

## Warnings in the docs
* "Tides and ocean currents are computed at 0.08° (~8 km) resolution… Accuracy at coastal areas is limited. **This is not suitable for coastal navigation** and does not replace your nautical almanac."
* Sea level height "may be completely unreliable further inland".
* Never present marine data as a safety signal. If it's used at all in Pocket Bartender (e.g. "beach day" drink themes), it's decoration only.

## Attribution
"All users of Open-Meteo data must provide a clear attribution to the providers of the models they use as well as a reference to Open-Meteo." Marine data includes E.U. Copernicus Marine Service, ECMWF, NOAA NCEP and DWD sources; see https://open-meteo.com/en/licence.

## Response
Same shape as the forecast API (`utc_offset_seconds`, `timezone`, `current`, `current_units`, `hourly`, `hourly_units`). Errors: HTTP 400 `{ "error": true, "reason": "..." }`.
