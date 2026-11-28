// Example 1: build a cache-friendly Open-Meteo forecast URL, validate the response with Zod,
// convert local times correctly, and turn the weather into a drink "trait" (not a recipe).
// Source notes: ../docs/open-meteo-forecast-api.md, ../docs/open-meteo-terms-caching-units.md
// Run: node 01-forecast-to-drink-hint.ts   (uses the recorded fixture; no network)
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";

const round2 = (n: number) => Math.round(n * 100) / 100;

export function forecastUrl(lat: number, lon: number): string {
  const u = new URL("https://api.open-meteo.com/v1/forecast");
  u.searchParams.set("latitude", String(round2(lat)));   // privacy + cache hits
  u.searchParams.set("longitude", String(round2(lon)));
  u.searchParams.set("current", "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,is_day");
  u.searchParams.set("forecast_days", "1");
  u.searchParams.set("timezone", "auto");
  return u.toString();
}

const Forecast = z.object({
  utc_offset_seconds: z.number().int(),
  timezone: z.string(),
  current_units: z.object({ temperature_2m: z.string(), apparent_temperature: z.string() }),
  current: z.object({
    time: z.string(),
    interval: z.number(),
    temperature_2m: z.number(),
    apparent_temperature: z.number(),
    relative_humidity_2m: z.number(),
    precipitation: z.number(),
    weather_code: z.number().int(),
    is_day: z.union([z.literal(0), z.literal(1)]),
  }),
});
type Forecast = z.infer<typeof Forecast>;

/** Local ISO time without offset + utc_offset_seconds -> real instant. */
export const toInstant = (localIso: string, utcOffsetSeconds: number) =>
  new Date(Date.parse(localIso + "Z") - utcOffsetSeconds * 1000);

const RAIN_CODES = new Set([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 97, 99]);
export type WeatherTrait = "hot" | "warm" | "mild" | "cold" | "rainy";

export function weatherTrait(f: Forecast): WeatherTrait {
  const c = f.current;
  assert.equal(f.current_units.apparent_temperature, "°C", "we request Celsius; never assume units");
  if (RAIN_CODES.has(c.weather_code) || c.precipitation > 0.2) return "rainy";
  const t = c.apparent_temperature;
  if (t >= 27) return "hot";
  if (t >= 20) return "warm";
  if (t >= 10) return "mild";
  return "cold";
}

// --- prove it ---
const url = forecastUrl(25.77456, -80.19371);
assert.ok(url.includes("latitude=25.77") && url.includes("longitude=-80.19"));
assert.ok(url.includes("timezone=auto"));

const parsed = Forecast.parse(JSON.parse(readFileSync(new URL("./fixtures/forecast-miami.json", import.meta.url), "utf8")));
assert.equal(parsed.timezone, "America/New_York");
assert.equal(toInstant(parsed.current.time, parsed.utc_offset_seconds).toISOString(), "2026-11-28T17:00:00.000Z"); // 12:00 EST = 17:00 UTC
assert.equal(weatherTrait(parsed), "warm"); // feels like 21.4 °C, overcast (code 3), no rain

// An Open-Meteo error body must not pass validation.
assert.equal(Forecast.safeParse({ error: true, reason: "Cannot initialize WeatherVariable" }).success, false);

console.log("PASS 01-forecast-to-drink-hint:", weatherTrait(parsed), url);
