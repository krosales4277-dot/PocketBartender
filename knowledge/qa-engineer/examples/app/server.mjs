// Minimal static server for the fixture app (Playwright's webServer starts it).
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
const port = Number(process.env.PORT ?? 4173);
createServer(async (req, res) => {
  const path = new URL(req.url, "http://x").pathname;
  if (path === "/" || path === "/index.html") { res.writeHead(200, { "content-type": "text/html" }); return res.end(await readFile(new URL("./index.html", import.meta.url))); }
  if (path === "/api/vision") { res.writeHead(500); return res.end(); }   // tests must mock it
  res.writeHead(404); res.end();
}).listen(port, "127.0.0.1");
