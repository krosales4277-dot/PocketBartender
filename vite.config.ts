import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

// The service worker is built separately by scripts/build-sw.mjs after this build,
// so it can precache the exact hashed files written to dist/.
export default defineConfig({
  build: {
    outDir: "dist",
    target: "es2022",
    sourcemap: false,
    // Keep everything as files: CSP is script-src 'self' / style-src 'self' with no inline code.
    assetsInlineLimit: 0,
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        notFound: fileURLToPath(new URL("./404.html", import.meta.url)),
      },
    },
  },
});
