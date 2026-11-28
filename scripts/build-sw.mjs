// Builds sw/sw.ts → dist/sw.js (classic script at the site root, scope "/") after `vite build`.
// The precache list is the exact set of files Vite wrote, so a new deploy always gets a new cache version.
import { build } from "vite";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const dist = join(root, "dist");

// Files that must never be precached: Netlify config files, the SW itself, the 404 page.
const EXCLUDE = new Set(["/sw.js", "/_headers", "/_redirects", "/404.html"]);

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(dist)
  .map((p) => "/" + relative(dist, p).split(sep).join("/"))
  .filter((p) => !EXCLUDE.has(p))
  .sort();
// "/" is cached as the shell (Netlify serves index.html there); "/index.html" itself isn't needed twice.
const precache = files.map((p) => (p === "/index.html" ? "/" : p));

const hash = createHash("sha256");
for (const f of files) hash.update(f).update(readFileSync(join(dist, f)));
const version = hash.digest("hex").slice(0, 12);

await build({
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  define: { __PRECACHE__: JSON.stringify(precache), __SW_VERSION__: JSON.stringify(version) },
  build: {
    outDir: dist,
    emptyOutDir: false,
    copyPublicDir: false,
    target: "es2022",
    minify: true,
    lib: { entry: join(root, "sw", "sw.ts"), formats: ["iife"], name: "pbsw", fileName: () => "sw.js" },
  },
});
console.log(`sw.js built: version ${version}, ${precache.length} precached files`);
