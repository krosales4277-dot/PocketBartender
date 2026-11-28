# Typed contracts with Zod 4

Source: https://zod.dev (docs site; read 2026-11-28). The exact calls below were verified by running `../examples/02-shared-contract.ts` against zod 4.6.7.

* Define once in `src/shared/contracts/`, import from both the browser and the function.
* `Schema.parse(x)` returns typed data or throws a `ZodError`; `Schema.safeParse(x)` returns `{ success: true, data }` or `{ success: false, error }` — use `safeParse` at boundaries so bad input becomes a 400, not a crash.
* `z.infer<typeof Schema>` gives the TypeScript type; never hand-write a duplicate interface.
* `z.object({...}).strict()` rejects unknown keys (good for request bodies); plain `z.object` strips them (good for upstream responses that may grow).
* `error.issues` is an array of `{ path, message, code }`; `z.prettifyError(error)` gives a readable multi-line string for logs (never send it to the browser).
* Breaking changes get a new contract version (`v2`), because installed PWAs may run older code for a while.
