// Build-time CSP step: adds our exact Supabase origin to connect-src in dist/_headers (D7).
// SUPABASE_URL (or VITE_SUPABASE_URL) must be exactly https://<ref>.supabase.co, else the build fails.
// Unset (for example a Deploy Preview or a production build before Supabase is set up) adds nothing and passes.
// A custom Supabase domain (not <ref>.supabase.co) is deliberately rejected: using one needs a human change here
// and in the CSP test, reviewed by security-expert. Usage: node scripts/write-csp.mjs [dist]
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ORIGIN = /^https:\/\/[a-z0-9]{20}\.supabase\.co$/;

/** @param {Record<string, string | undefined>} env @returns {string | null} the validated origin, or null when unset. Throws on anything else. */
export function supabaseOrigin(env) {
  // Forgive harmless formatting from the Netlify UI: surrounding spaces or quotes and trailing slashes.
  const tidy = (/** @type {string | undefined} */ v) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim().replace(/\/+$/, "");
  const a = tidy(env.SUPABASE_URL);
  const b = tidy(env.VITE_SUPABASE_URL);
  if (a && b && a !== b) throw new Error("SUPABASE_URL and VITE_SUPABASE_URL differ; set them to the same value");
  const url = a || b;
  if (!url) return null;
  if (!ORIGIN.test(url)) throw new Error("SUPABASE_URL must be exactly https://<project-ref>.supabase.co (20 lowercase letters/digits, no path, port, slash or wildcard)");
  return url;
}

/** @param {string} headers @param {string | null} origin @returns {string} */
export function addConnectSrc(headers, origin) {
  const cspLines = headers.split("\n").filter((l) => /^\s*Content-Security-Policy:/i.test(l));
  if (cspLines.length > 1) throw new Error("more than one Content-Security-Policy line in _headers; refusing to guess which to change");
  if (!origin) return headers;
  let found = false;
  const out = headers.replace(/^(\s*Content-Security-Policy:.*?connect-src)([^;\n]*)/m, (_m, head, list) => {
    found = true;
    const items = list.trim().split(/\s+/).filter(Boolean);
    return items.includes(origin) ? head + list : `${head} ${[...items, origin].join(" ")}`;
  });
  if (!found) throw new Error("no Content-Security-Policy connect-src directive found in _headers");
  const csp = out.split("\n").find((l) => /^\s*Content-Security-Policy:/i.test(l)) ?? "";
  if (out.split(origin).length - 1 !== 1) throw new Error("the Supabase origin must appear exactly once in _headers after writing");
  if (csp.includes("*")) throw new Error("the Content-Security-Policy contains a wildcard; refusing to write");
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const dir = process.argv[2] ?? "dist";
    const file = join(dir, "_headers");
    if (!existsSync(file)) throw new Error(`${file} not found; run the build first`);
    const origin = supabaseOrigin(process.env);
    if (!origin) console.log("write-csp: SUPABASE_URL not set; connect-src stays 'self'");
    else {
      writeFileSync(file, addConnectSrc(readFileSync(file, "utf8"), origin));
      console.log("write-csp: added the Supabase origin to connect-src");
    }
  } catch (e) {
    console.error(`write-csp: ${e instanceof Error ? e.message : "failed"}`);
    process.exit(1);
  }
}
