// Example 2: one contract module shared by the browser and the function. The function validates the
// request (400 on bad input), the browser validates the response (drift → graceful fallback).
// Docs: ../docs/zod-contracts.md   Run: node 02-shared-contract.ts
import assert from "node:assert/strict";
import { z } from "zod";

// ---- src/shared/contracts/candidates.ts ----
export const CandidatesRequest = z.object({
  ingredients: z.array(z.string().trim().min(1).max(60)).min(1).max(30),
  alcohol: z.enum(["any", "none"]).default("any"),
}).strict();
export const DrinkSummary = z.object({
  id: z.string().regex(/^\d+$/),
  name: z.string(),
  alcoholic: z.enum(["Alcoholic", "Non alcoholic", "Optional alcohol"]),
  thumb: z.string().url(),
  have: z.array(z.string()),
  missing: z.array(z.string()),
});
export const CandidatesResponse = z.object({ version: z.literal(1), drinks: z.array(DrinkSummary) });
export type CandidatesRequest = z.infer<typeof CandidatesRequest>;
export type CandidatesResponse = z.infer<typeof CandidatesResponse>;

// ---- netlify/functions/drinks-candidates.mts (shape) ----
export async function handler(req: Request): Promise<Response> {
  const parsed = CandidatesRequest.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: { code: "bad_request", message: "Invalid ingredients." } }, { status: 400 });
  const body: CandidatesResponse = { version: 1, drinks: [{ id: "11007", name: "Margarita", alcoholic: "Alcoholic",
    thumb: "https://www.thecocktaildb.com/images/media/drink/5noda61589575158.jpg", have: parsed.data.ingredients, missing: ["Triple sec"] }] };
  return Response.json(CandidatesResponse.parse(body));             // never send what we didn't validate
}

// ---- src/lib/api.ts (browser) ----
export async function fetchCandidates(req: CandidatesRequest, fetchImpl: typeof fetch): Promise<CandidatesResponse | null> {
  const res = await fetchImpl("/api/drinks/candidates", { method: "POST", body: JSON.stringify(req) });
  if (!res.ok) return null;
  const parsed = CandidatesResponse.safeParse(await res.json());
  return parsed.success ? parsed.data : null;                       // contract drift → show the "try again" state
}

// --- prove it ---
const call = (body: unknown) => handler(new Request("https://pb.test/api/drinks/candidates", { method: "POST", body: JSON.stringify(body) }));
assert.equal((await call({ ingredients: ["Tequila", "Lime juice"] })).status, 200);
assert.equal((await call({ ingredients: [] })).status, 400);
assert.equal((await call({ ingredients: ["Gin"], admin: true })).status, 400, "strict: unknown keys rejected");
const ok = CandidatesRequest.parse({ ingredients: ["  Gin  "] });
assert.deepEqual(ok, { ingredients: ["Gin"], alcohol: "any" }, "trim + default applied");

const viaFn = (async (_u: any, init: any) => handler(new Request("https://pb.test/x", init))) as typeof fetch;
const data = await fetchCandidates({ ingredients: ["Tequila"], alcohol: "any" }, viaFn);
assert.equal(data?.drinks[0].name, "Margarita");
const drifted = (async () => Response.json({ version: 2, items: [] })) as typeof fetch;
assert.equal(await fetchCandidates({ ingredients: ["Tequila"], alcohol: "any" }, drifted), null);

const bad = CandidatesRequest.safeParse({ ingredients: [""] });
assert.equal(bad.success, false);
assert.deepEqual(bad.error!.issues[0].path, ["ingredients", 0]);
assert.match(z.prettifyError(bad.error!), /ingredients\[0\]|ingredients\.0/);
console.log("PASS 02-shared-contract: request validated server-side, response validated client-side, drift handled");
