// Example 1: a production-shaped Netlify function (/api/vision shape, Claude call stubbed):
// config with path, method and one of our two rate-limit rules; input validation; the function
// sets its OWN security headers because _headers does not apply to function responses.
// Docs: ../docs/netlify-functions-api-and-limits.md, ../docs/netlify-headers.md, ../docs/netlify-rate-limiting.md
// Run: node 01-function-with-config.ts
import assert from "node:assert/strict";
import type { Config, Context } from "@netlify/functions";   // type-only: erased at runtime
import { z } from "zod";

const Body = z.object({ imageBase64: z.string().min(100).max(8_000_000), mediaType: z.enum(["image/jpeg", "image/png", "image/webp"]) }).strict();

const json = (status: number, data: unknown) => new Response(JSON.stringify(data), { status, headers: {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
} });

export function makeVisionHandler(analyse: (b: z.infer<typeof Body>) => Promise<{ items: string[] }>) {
  return async (req: Request, _context: Context) => {
    if (req.method !== "POST") return json(405, { error: { code: "method_not_allowed", message: "Use POST." } });
    if (Number(req.headers.get("content-length") ?? 0) > 6_000_000) return json(413, { error: { code: "too_large", message: "Photo too large. Try again." } }); // 6 MB buffered limit
    let body: unknown;
    try { body = await req.json(); } catch { return json(400, { error: { code: "bad_json", message: "Invalid request." } }); }
    const parsed = Body.safeParse(body);
    if (!parsed.success) return json(400, { error: { code: "bad_request", message: "Invalid photo." } });
    try { return json(200, await analyse(parsed.data)); }
    catch { return json(502, { error: { code: "upstream", message: "Couldn't read the photo. Please try again." } }); } // no upstream details
  };
}

export const config: Config = {
  path: "/api/vision",
  method: ["POST"],
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"], action: "rate_limit" }, // rule 1 of 2 (Free plan)
};

// --- prove it ---
const ctx = {} as Context;
const handler = makeVisionHandler(async () => ({ items: ["Gin", "Lime"] }));
const ok = await handler(new Request("https://pb.test/api/vision", { method: "POST", body: JSON.stringify({ imageBase64: "A".repeat(200), mediaType: "image/jpeg" }) }), ctx);
assert.equal(ok.status, 200);
assert.deepEqual(await ok.json(), { items: ["Gin", "Lime"] });
assert.equal(ok.headers.get("x-content-type-options"), "nosniff");
assert.equal(ok.headers.get("cache-control"), "no-store");
assert.equal((await handler(new Request("https://pb.test/api/vision"), ctx)).status, 405);
assert.equal((await handler(new Request("https://pb.test/api/vision", { method: "POST", body: "{" }), ctx)).status, 400);
assert.equal((await handler(new Request("https://pb.test/api/vision", { method: "POST", body: JSON.stringify({ imageBase64: "x", mediaType: "image/gif" }) }), ctx)).status, 400);
const failing = makeVisionHandler(async () => { throw new Error("Anthropic 529 overloaded_error at https://api…"); });
const err = await failing(new Request("https://pb.test/api/vision", { method: "POST", body: JSON.stringify({ imageBase64: "A".repeat(200), mediaType: "image/png" }) }), ctx);
assert.equal(err.status, 502);
assert.doesNotMatch(await err.text(), /Anthropic|overloaded|https/, "no upstream details leak");
assert.ok(config.rateLimit!.windowSize! <= 180, "windowSize max is 180 s");
console.log("PASS 01-function-with-config: validation, own security headers, generic errors, rate-limit config");
