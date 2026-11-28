// @ts-check
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import globals from "globals";

export default tseslint.config(
  { ignores: ["dist/", "node_modules/", "knowledge/", "test-results/", "playwright-report/"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.browser } },
    rules: {
      // Security (docs/06-auth-and-roles.md §4): never build HTML from strings. Use DOM APIs and textContent.
      "no-restricted-properties": [
        "error",
        { property: "innerHTML", message: "Use textContent / DOM APIs (XSS = account takeover, D7)." },
        { property: "outerHTML", message: "Use DOM APIs." },
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.property.name='insertAdjacentHTML']", message: "Use DOM APIs." },
        { selector: "CallExpression[callee.object.name='document'][callee.property.name='write']", message: "Use DOM APIs." },
      ],
      "no-eval": "error",
      "no-implied-eval": "error",
      "no-new-func": "error",
    },
  },
  {
    files: ["sw/**/*.ts"],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.ts", "*.config.js", "tests/**/*.ts"],
    languageOptions: { globals: { ...globals.node } },
  },
);
