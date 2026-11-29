import { defineConfig } from "vitest/config";

// Meta-tests for the build guards (tests/guards/*.meta.ts). They start the sandbox runner as a child process,
// so they run in plain Vitest, not inside the sandbox (`npm run test:guards`). Human-only, like tests/guards/.
export default defineConfig({
  test: {
    include: ["tests/guards/**/*.meta.ts"],
    environment: "node",
    testTimeout: 60_000,
  },
});
