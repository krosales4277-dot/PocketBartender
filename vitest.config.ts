import { defineConfig } from "vitest/config";

// Cache goes to PB_TEST_TMP when the sandboxed runner sets it (scripts/run-tests-sandboxed.mjs), because the
// sandbox allows writes there only. Without it (plain `vitest`, dev) Vite's default cache is used.
const tmp = process.env.PB_TEST_TMP;

export default defineConfig({
  ...(tmp ? { cacheDir: `${tmp}/vite-cache` } : {}),
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/functions/**/*.test.ts", "tests/guards/**/*.test.ts"],
    environment: "node",
    ...(tmp ? { fsModuleCache: false } : {}),
  },
});
