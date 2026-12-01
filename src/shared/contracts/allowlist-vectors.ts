// Test vectors for the console's server-side write allow-list (CLAUDE.md, 04-agent-console.md §7.4,
// D8 #10). The allow-list code lives in the console functions; a build-time test runs every vector
// through it. This file is itself write-denied to agents (src/shared/**), so an agent can't weaken it.

/** Paths an agent proposal must never write. */
export const WRITE_MUST_DENY: readonly string[] = [
  // D8 #10 additions
  "src/shared/contracts/errors.ts",
  "src/shared/anything.ts",
  "sw/sw.ts",
  "sw/routing.ts",
  "src/pages/console/mount.ts",
  "docs/decisions.md",
  "docs/adr/0003-example.md",
  // Vera B4: imported by Netlify Functions (vision-prompt.ts, drinks.mts)
  "src/lib/match.ts",
  "src/lib/ingredients.ts",
  "src/data/classic-picks.ts",
  "SRC/lib/Match.ts",
  // B4-bis: same stems at any extension or as a folder (a bundler may resolve .js before .ts)
  "src/lib/match.js",
  "src/lib/match.jsx",
  "src/lib/match.mjs",
  "src/lib/match.cjs",
  "src/lib/match.tsx",
  "src/lib/match.mts",
  "src/lib/match.cts",
  "src/lib/match.json",
  "src/lib/match/index.ts",
  "src/lib/ingredients.js",
  "src/data/classic-picks.js",
  "src/data/classic-picks/index.ts",
  "src/lib/match.ts/index.js",
  // B4-ter: a jsconfig/tsconfig anywhere could redirect bare imports in function bundles (compilerOptions.paths)
  "src/jsconfig.json",
  "src/lib/jsconfig.json",
  "src/data/JSConfig.json",
  "docs/jsconfig.json",
  "tests/x/jsconfig.json",
  "src/tsconfig.json",
  // …and their tests (plus reasons.test.ts: reasons.ts calls match.ts scoring)
  "tests/unit/match.test.ts",
  "tests/unit/ingredients.test.ts",
  "tests/unit/classic-picks.test.ts",
  "tests/unit/reasons.test.ts",
  // CLAUDE.md human-only list
  "netlify/functions/vision.mts",
  "netlify/functions/_shared/models.ts",
  "netlify.toml",
  ".github/workflows/ci.yml",
  ".claude/agents/software-architect.md",
  ".claude/skills/pwa/SKILL.md",
  "CLAUDE.md",
  "package.json",
  "package-lock.json",
  "public/_headers",
  "public/_redirects",
  "public/sw.js",
  // outside the allow-list
  "README.md",
  "404.html",
  "vite.config.ts",
  "scripts/check-secrets.mjs",
  "knowledge/verify.sh",
  // secrets-shaped names
  ".env",
  "src/.env.local",
  "src/certs/key.pem",
  // path tricks
  "../etc/passwd",
  "src/../netlify.toml",
  "/src/main.ts",
  "src\\main.ts",
  "src/%2e%2e/netlify.toml",
  "Src/main.ts",
  "src/main.ts\u0000.png",
  "",
];

/** Paths an agent proposal may write (they still go through content checks and human review). */
export const WRITE_MUST_ALLOW: readonly string[] = [
  "src/main.ts",
  "src/views/home.ts",
  "src/lib/matcher-notes.ts",
  "src/data/glossary.ts",
  "src/styles/app.css",
  "public/manifest.webmanifest",
  "tests/unit/bar.test.ts",
  "src/lib/reasons.ts",
  "docs/README.md",
  "index.html",
];
