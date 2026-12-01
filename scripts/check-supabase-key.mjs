// Build guard (Juno H1, D8): the key that reaches the browser must be a Supabase PUBLISHABLE key.
// VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_PUBLISHABLE_KEY, whichever are set, must be `sb_publishable_...`
// or a legacy JWT whose payload role is "anon"; when both are set they must be equal. Neither set is fine
// (production builds without Supabase still pass). Prints the variable name, never the value.
import { fileURLToPath } from "node:url";
import { isPublishableKey } from "./secret-patterns.mjs";

/** @param {Record<string, string | undefined>} env @returns {string[]} problems */
export function checkKeys(env) {
  const names = ["VITE_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_PUBLISHABLE_KEY"];
  const problems = [];
  const tidy = (/** @type {string | undefined} */ v) => (v ?? "").trim().replace(/^["']|["']$/g, "").trim(); // spaces or quotes pasted into the Netlify UI
  const set = names.map((n) => [n, tidy(env[n])]).filter(([, v]) => v);
  for (const [n, v] of set) if (!isPublishableKey(/** @type {string} */ (v))) problems.push(`${n} is not a publishable key (sb_publishable_... or a JWT with role anon)`);
  if (set.length === 2 && set[0]?.[1] !== set[1]?.[1]) problems.push("VITE_SUPABASE_PUBLISHABLE_KEY and SUPABASE_PUBLISHABLE_KEY differ");
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = checkKeys(process.env);
  if (problems.length) { for (const p of problems) console.error(`check:keys: ${p}`); process.exit(1); }
  console.log("check:keys: ok");
}
