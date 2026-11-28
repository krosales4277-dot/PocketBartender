# Open-Meteo Forecast API: reference notes

Source: https://open-meteo.com/en/docs (read 2026-11-28). Quotes are from that page.

## Endpoint
`GET https://api.open-meteo.com/v1/forecast` — "accepts a geographical coordinate, a list of weather variables and responds with a JSON hourly weather forecast for 7 days. Time always starts at 0:00 today and contains 168 hours."

## Parameters we use
| Parameter | Format | Default | Notes from the docs |
|---|---|---|---|
| `latitude`, `longitude` | float, required | — | WGS84. "For North and South America locations use negative longitudes." Comma-separated lists return a list of results. |
| `current` | string array | — | Variables for current conditions. "Every weather variable available in hourly data, is available as current condition as well." Based on 15-minutely model data. |
| `hourly` | string array | — | Comma-separated or repeated `&hourly=`. |
| `daily` | string array | — | "If daily weather variables are specified, parameter timezone is required." |
| `timezone` | string | `GMT` | Any tz-database name; `auto` resolves it from the coordinates. |
| `forecast_days` | int 0–16 | 7 | We use `1`. |
| `forecast_hours`, `past_hours` | int > 0 | — | Count from the current hour instead of today. |
| `temperature_unit` | string | `celsius` | `fahrenheit` converts all temperatures. |
| `wind_speed_unit` | string | `kmh` | `ms`, `mph`, `kn`. |
| `precipitation_unit` | string | `mm` | `inch`. |
| `timeformat` | string | `iso8601` | `unixtime` = seconds since 1970 UTC. |
| `cell_selection` | string | `land` | `sea`, `nearest`. |
| `apikey` | string | — | "Only required to commercial use… The server URL requires the prefix customer-." |

"Additional optional URL parameters will be added. For API stability, no required parameters will be added in the future!"

## Variables we use (current / hourly)
| Variable | Unit | Valid time | Meaning |
|---|---|---|---|
| `temperature_2m` | °C (°F) | instant | Air temperature at 2 m |
| `apparent_temperature` | °C (°F) | instant | "Perceived feels-like temperature combining wind chill factor, relative humidity and solar radiation" |
| `relative_humidity_2m` | % | instant | |
| `precipitation` | mm (inch) | preceding hour sum (15 min for `current`) | Rain + showers + snow |
| `precipitation_probability` | % | preceding hour | Probability of > 0.1 mm, from ensemble models |
| `weather_code` | WMO code | instant | See table below |
| `wind_speed_10m` | km/h (mph, m/s, kn) | instant | |
| `is_day` | 0/1 | instant | 1 = daylight |

## Response shape
```json
{ "latitude": 52.52, "longitude": 13.419, "elevation": 44.812, "generationtime_ms": 2.2,
  "utc_offset_seconds": 0, "timezone": "Europe/Berlin", "timezone_abbreviation": "CEST",
  "current": { "time": "...", "interval": 900, "temperature_2m": 20.8 },
  "current_units": { "temperature_2m": "°C" },
  "hourly": { "time": ["2022-07-01T00:00", "..."], "temperature_2m": [13, 12.7] },
  "hourly_units": { "temperature_2m": "°C" } }
```
* `latitude/longitude` in the response are the **grid-cell centre**, "a few kilometres away from the requested coordinate".
* `current.interval` is the window in seconds for summed/averaged values (900 = 15 min).
* Hourly/daily data are parallel arrays: `hourly.time[i]` belongs to `hourly.<var>[i]`.

## Time zones (important)
* Default timezone is **GMT**. With `timezone=auto` or a name, timestamps are local ISO strings **without an offset** (e.g. `"2026-11-28T12:00"`), and the offset comes separately in `utc_offset_seconds`.
* The offset is "resolved at request time and fixed throughout the response, including across daylight saving time transitions". DST changes inside the range are **ignored**. For DST-correct local times, request `timeformat=unixtime` and convert with the returned `timezone` name.
* To turn an ISO time into a real instant: `Date.parse(time + "Z") - utc_offset_seconds * 1000`.

## Errors
HTTP 400 with `{ "error": true, "reason": "Cannot initialize WeatherVariable from invalid String value tempeture_2m for key hourly" }`. Typos in variable names fail the whole request.

## WMO weather codes (`weather_code`)
0 Clear sky · 1 Mainly clear · 2 Partly cloudy · 3 Overcast · 45 Fog · 48 Depositing rime fog · 51/53/55 Drizzle light/moderate/dense · 56/57 Freezing drizzle · 61/63/65 Rain slight/moderate/heavy · 66/67 Freezing rain · 71/73/75 Snowfall slight/moderate/heavy · 77 Snow grains · 80/81/82 Rain showers slight/moderate/violent · 85/86 Snow showers · 95 Thunderstorm · 96/99 Thunderstorm with hail (only some models) · 97 Heavy thunderstorm. "The API only returns numeric weather codes. To display descriptions, map the codes on the client."

## Models
Default `best_match` combines the best models for the location ("a global backbone of DWD ICON, NOAA GFS and ECMWF IFS" plus regional models, e.g. NOAA RRFS in North America with 15-minutely data). Don't pin a model unless there's a reason.
