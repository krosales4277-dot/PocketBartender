// Example 2 proof: serve ./site on localhost (a secure context), let the service worker install,
// go offline, and check what still works. Uses the preinstalled Chromium via @playwright/test 1.63.
// Run: node prove-offline.ts
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { chromium } from "@playwright/test";

const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" };
const server = createServer(async (req, res) => {
  const path = new URL(req.url!, "http://x").pathname;
  if (path.startsWith("/api/drinks/lookup")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"drinks":[{"idDrink":"11007","strDrink":"Margarita"}]}'); }
  if (path.startsWith("/api/vision")) { res.writeHead(200, { "content-type": "application/json" }); return res.end('{"items":[]}'); }
  const file = path === "/" ? "/index.html" : path;
  try {
    const body = await readFile(new URL("./site" + file, import.meta.url));
    res.writeHead(200, { "content-type": TYPES[file.slice(file.lastIndexOf("."))] ?? "application/octet-stream", "cache-control": file === "/sw.js" ? "no-cache" : "max-age=0" });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${(server.address() as any).port}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto(origin + "/");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                                     // now controlled
  assert.ok(await page.evaluate(() => !!navigator.serviceWorker.controller), "page is controlled by the SW");
  const online = await page.evaluate(() => fetch("/api/drinks/lookup?i=11007").then(r => r.json()));
  assert.equal(online.drinks[0].strDrink, "Margarita");

  await context.setOffline(true);
  await page.reload();                                                     // shell from cache
  assert.equal(await page.textContent("h1"), "Pocket Bartender");
  assert.equal(await page.textContent("#status"), "Ready");
  const offlineData = await page.evaluate(() => fetch("/api/drinks/lookup?i=11007").then(r => r.json()));
  assert.equal(offlineData.drinks[0].strDrink, "Margarita", "network-first fell back to cache");
  const vision = await page.evaluate(() => fetch("/api/vision", { method: "POST" }).then(() => "ok", () => "failed"));
  assert.equal(vision, "failed", "/api/vision is never served from cache");
  console.log("PASS 02-offline-shell: shell and cached recipe work offline; vision correctly unavailable");
} finally {
  await browser.close();
  server.close();
}
