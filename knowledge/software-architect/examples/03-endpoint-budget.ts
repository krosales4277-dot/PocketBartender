// Example 3: an "architecture fitness" check — every endpoint we design must fit the platform limits
// in ../docs/platform-constraints.md. Run: node 03-endpoint-budget.ts
import assert from "node:assert/strict";

type Endpoint = { path: string; kind: "sync" | "stream" | "background"; p95Seconds: number; maxRequestKB: number; maxResponseKB: number; rateLimitRule: boolean; public: boolean; costsMoney: boolean };
const LIMITS = { sync: { s: 60, reqKB: 6 * 1024, resKB: 6 * 1024 }, stream: { s: 60, reqKB: 6 * 1024, resKB: 20 * 1024 }, background: { s: 15 * 60, reqKB: 256, resKB: 256 } };
const FREE_PLAN_RULES = 2;

export function check(endpoints: Endpoint[]): string[] {
  const p: string[] = [];
  for (const e of endpoints) {
    const l = LIMITS[e.kind];
    if (e.p95Seconds > l.s * 0.8) p.push(`${e.path}: p95 ${e.p95Seconds}s leaves < 20% headroom under ${l.s}s`);
    if (e.maxRequestKB > l.reqKB) p.push(`${e.path}: request ${e.maxRequestKB} KB > ${l.reqKB} KB`);
    if (e.maxResponseKB > l.resKB) p.push(`${e.path}: response ${e.maxResponseKB} KB > ${l.resKB} KB`);
    if (e.public && e.costsMoney && !e.rateLimitRule) p.push(`${e.path}: public and costs money but has no rate-limit rule`);
  }
  const rules = endpoints.filter(e => e.rateLimitRule).length;
  if (rules > FREE_PLAN_RULES) p.push(`${rules} rate-limit rules > ${FREE_PLAN_RULES} allowed on the Free plan`);
  return p;
}

const design: Endpoint[] = [
  { path: "/api/vision", kind: "sync", p95Seconds: 8, maxRequestKB: 600, maxResponseKB: 4, rateLimitRule: true, public: true, costsMoney: true },
  { path: "/api/console/login", kind: "sync", p95Seconds: 1, maxRequestKB: 1, maxResponseKB: 1, rateLimitRule: true, public: true, costsMoney: false },
  { path: "/api/drinks/candidates", kind: "sync", p95Seconds: 2, maxRequestKB: 4, maxResponseKB: 200, rateLimitRule: false, public: true, costsMoney: false },
  { path: "/api/weather", kind: "sync", p95Seconds: 1, maxRequestKB: 1, maxResponseKB: 1, rateLimitRule: false, public: true, costsMoney: false },
  { path: "/api/console/chat", kind: "stream", p95Seconds: 45, maxRequestKB: 400, maxResponseKB: 200, rateLimitRule: false, public: false, costsMoney: true },
  { path: "/.netlify/functions/agent-run-background", kind: "background", p95Seconds: 600, maxRequestKB: 1, maxResponseKB: 0, rateLimitRule: false, public: false, costsMoney: true },
];
assert.deepEqual(check(design), []);

// A tempting but wrong design: chat as a plain sync call with long agent work, plus a third rule.
const wrong = [...design.slice(0, 2), { path: "/api/console/chat", kind: "sync" as const, p95Seconds: 90, maxRequestKB: 400, maxResponseKB: 200, rateLimitRule: true, public: false, costsMoney: true }];
assert.deepEqual(check(wrong), ["/api/console/chat: p95 90s leaves < 20% headroom under 60s", "3 rate-limit rules > 2 allowed on the Free plan"]);
console.log(`PASS 03-endpoint-budget: ${design.length} endpoints fit Netlify limits and the Free plan`);
