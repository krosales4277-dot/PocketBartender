// Example 1: check a manifest against the installability rules in ../../docs/installability-ios-android.md
// (MDN + web.dev). Good manifest must pass; a broken one must report every problem.
// Run: node check-manifest.ts
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

type Icon = { src: string; sizes: string; type?: string; purpose?: string };
type Manifest = { name?: string; short_name?: string; icons?: Icon[]; start_url?: string; display?: string;
  display_override?: string[]; prefer_related_applications?: boolean; scope?: string; id?: string };

const DISPLAY = new Set(["fullscreen", "standalone", "minimal-ui", "window-controls-overlay"]);

export function installabilityProblems(m: Manifest): string[] {
  const p: string[] = [];
  if (!m.name && !m.short_name) p.push("needs name or short_name");
  const sizes = new Set((m.icons ?? []).flatMap(i => i.sizes.split(/\s+/)));
  if (!sizes.has("192x192")) p.push("needs a 192x192 icon");
  if (!sizes.has("512x512")) p.push("needs a 512x512 icon");
  if (!m.start_url) p.push("needs start_url");
  const modes = [...(m.display_override ?? []), ...(m.display ? [m.display] : [])];
  if (!modes.some(d => DISPLAY.has(d))) p.push("display must be fullscreen, standalone, minimal-ui or window-controls-overlay");
  if (m.prefer_related_applications === true) p.push("prefer_related_applications must be absent or false");
  // Project rules (not browser rules): keep these too.
  if (!(m.icons ?? []).some(i => i.purpose?.split(" ").includes("maskable"))) p.push("project: add a maskable icon");
  if (m.start_url && m.scope && !new URL(m.start_url, "https://x.test").pathname.startsWith(new URL(m.scope, "https://x.test").pathname))
    p.push("start_url must be inside scope");
  return p;
}

const good: Manifest = JSON.parse(readFileSync(new URL("./manifest.webmanifest", import.meta.url), "utf8"));
assert.deepEqual(installabilityProblems(good), []);

const bad: Manifest = { short_name: "", icons: [{ src: "/i.png", sizes: "144x144" }], display: "browser", prefer_related_applications: true };
assert.deepEqual(installabilityProblems(bad), [
  "needs name or short_name", "needs a 192x192 icon", "needs a 512x512 icon", "needs start_url",
  "display must be fullscreen, standalone, minimal-ui or window-controls-overlay",
  "prefer_related_applications must be absent or false", "project: add a maskable icon",
]);
console.log("PASS 01-manifest: good manifest installable; broken manifest reports 7 problems");
