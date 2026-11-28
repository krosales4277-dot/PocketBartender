---
name: typescript
description: "TypeScript conventions for Pocket Bartender's browser code and Netlify Functions: strict mode, shared types, Zod validation, error handling. Use when writing or reviewing any .ts/.tsx/.mts code."
metadata:
  roster-id: S06
  owner: software-architect
---

# TypeScript conventions

- `strict: true`, `noUncheckedIndexedAccess: true`. No `any`; use `unknown` and narrow.
- ES modules everywhere. Functions use `.mts`. No `__dirname` in ESM; use `import.meta.url`.
- Validate every external input with Zod at the boundary (request bodies, API responses from TheCocktailDB/Open-Meteo, Claude tool inputs). Types come from `z.infer`.
- Shared contracts in `src/shared/contracts/`; never duplicate a type on both sides.
- Pure functions for logic (scoring, parsing, allow-list checks) so they're easy to unit-test; side effects at the edges.
- Errors: throw typed errors inside, convert to `{ error: { code, message } }` at the function boundary. Don't swallow errors.
- Use the SDKs' own types (`Anthropic.MessageParam`, etc.) rather than redefining them.
- Small modules, named exports, no default-export barrels.
- Lint (ESLint) and typecheck (`tsc --noEmit`) must pass in CI.
