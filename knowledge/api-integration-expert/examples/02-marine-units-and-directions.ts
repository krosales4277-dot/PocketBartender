// Example 2: read the Marine API correctly: different host, explicit forecast_days,
// units from *_units, and the opposite direction conventions for waves vs currents.
// Source notes: ../docs/open-meteo-marine-api.md
// Run: node 02-marine-units-and-directions.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { z } from "zod";

export function marineUrl(lat: number, lon: number): string {
  const u = new URL("https://marine-api.open-meteo.com/v1/marine"); // not api.open-meteo.com
  u.searchParams.set("latitude", lat.toFixed(2));
  u.searchParams.set("longitude", lon.toFixed(2));
  u.searchParams.set("current", "wave_height,wave_direction,wave_period,sea_surface_temperature");
  u.searchParams.set("hourly", "wave_height");
  u.searchParams.set("forecast_days", "1"); // docs disagree on the default (5 vs 7): always send it
  u.searchParams.set("timezone", "auto");
  return u.toString();
}

const Marine = z.object({
  utc_offset_seconds: z.number(),
  current_units: z.object({ wave_height: z.string(), wave_direction: z.string(), sea_surface_temperature: z.string() }),
  current: z.object({ time: z.string(), wave_height: z.number(), wave_direction: z.number(), wave_period: z.number(), sea_surface_temperature: z.number() }),
  hourly: z.object({ time: z.array(z.string()), wave_height: z.array(z.number().nullable()) }),
});

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const compass = (deg: number) => COMPASS[Math.round(((deg % 360) + 360) % 360 / 45) % 8];

/** Waves report where they come FROM; currents report where they go TO. */
export const describeWaves = (deg: number) => `waves from the ${compass(deg)}`;
export const describeCurrent = (deg: number) => `current heading ${compass(deg)}`;

const m = Marine.parse(JSON.parse(readFileSync(new URL("./fixtures/marine-miami.json", import.meta.url), "utf8")));
assert.equal(m.current_units.wave_height, "m");
assert.equal(m.current_units.sea_surface_temperature, "°C");
assert.equal(m.hourly.time.length, m.hourly.wave_height.length, "parallel arrays");
assert.equal(describeWaves(m.current.wave_direction), "waves from the NE"); // 36°
assert.equal(describeCurrent(36), "current heading NE");
const maxWave = Math.max(...m.hourly.wave_height.filter((x): x is number => x !== null));
assert.equal(maxWave, 0.36);
assert.ok(marineUrl(25.77, -80.13).startsWith("https://marine-api.open-meteo.com/v1/marine?"));

console.log(`PASS 02-marine-units-and-directions: ${m.current.wave_height} m, ${describeWaves(m.current.wave_direction)}, SST ${m.current.sea_surface_temperature} °C`);
console.log("Reminder from the docs: not suitable for navigation or safety decisions.");
