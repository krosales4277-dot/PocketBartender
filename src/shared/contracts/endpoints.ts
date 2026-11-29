// The endpoint registry: every function route, who may call it, and the limits it must fit.
// Build-time checks (ADR 0002 §7) compare netlify/functions/*.mts against this list.
// v1 has no background functions (D8 follow-up): no console-jobs, no agent-run-background.
export type Auth = "public" | "signed_in" | "super_admin";
export type Kind = "sync" | "stream";

/**
 * The guard from netlify/functions/_shared/auth.ts that must be the FIRST awaited call for the route.
 *   requireUser              signed in (user or super_admin)
 *   requireSuperAdmin        super_admin (read-only console routes)
 *   requireConsoleWrite      request checks (Sec-Fetch-Site, Origin, x-pb-console) + super_admin
 *   requireRecentSuperAdmin  requireConsoleWrite + sign-in ≤ 5 min (Approve)
 */
export type Guard = "none" | "requireUser" | "requireSuperAdmin" | "requireConsoleWrite" | "requireRecentSuperAdmin";
export const GUARD_NAMES = ["requireUser", "requireSuperAdmin", "requireConsoleWrite", "requireRecentSuperAdmin"] as const;

export interface Endpoint {
  /** Function file name in netlify/functions/ (without .mts). */
  fn: string;
  method: "GET" | "POST";
  /** Path as written in docs; the function's config.path may use a wildcard covering several. */
  path: string;
  auth: Auth;
  guard: Guard;
  kind: Kind;
  /** Carries one of the Free plan's two rate-limit rules (D3, D8 #5). */
  rateLimitRule: boolean;
  /** Calls Claude or GitHub (money or code). Checks the daily budget first when it calls Claude. */
  costly: boolean;
  /** Sec-Fetch-Site + Origin + x-pb-console checks (state-changing console routes). */
  requestChecks: boolean;
  /** Sign-in in the last 5 minutes (Approve; D8 #7). */
  recentSignIn: boolean;
  /** Response caching: "public" (shared cache, SW network-first) or "no-store". */
  cache: "public" | "no-store";
}

const base = { rateLimitRule: false, costly: false, requestChecks: false, recentSignIn: false, cache: "no-store" } as const;

export const ENDPOINTS: readonly Endpoint[] = [
  // Drinks: one function, config.path "/api/drinks/*", one rate-limit rule for all of them. Public (D8 #4).
  { ...base, fn: "drinks", method: "GET", path: "/api/drinks/picks", auth: "public", guard: "none", kind: "sync", rateLimitRule: true, cache: "public" },
  { ...base, fn: "drinks", method: "GET", path: "/api/drinks/lookup", auth: "public", guard: "none", kind: "sync", rateLimitRule: true, cache: "public" },
  { ...base, fn: "drinks", method: "GET", path: "/api/drinks/candidates", auth: "public", guard: "none", kind: "sync", rateLimitRule: true, cache: "public" },
  // Vision: rule 1, signed in, budget (≤ 70 % share) + per-user daily counter.
  { ...base, fn: "vision", method: "POST", path: "/api/vision", auth: "signed_in", guard: "requireUser", kind: "sync", rateLimitRule: true, costly: true },
  // Console: super_admin, limited by Blobs counters (no rules left on the Free plan).
  { ...base, fn: "console-agents", method: "GET", path: "/api/console/agents", auth: "super_admin", guard: "requireSuperAdmin", kind: "sync" },
  { ...base, fn: "console-chat", method: "POST", path: "/api/console/chat", auth: "super_admin", guard: "requireConsoleWrite", kind: "stream", costly: true, requestChecks: true },
  { ...base, fn: "console-proposals", method: "GET", path: "/api/console/proposals", auth: "super_admin", guard: "requireSuperAdmin", kind: "sync" },
  { ...base, fn: "console-proposals", method: "GET", path: "/api/console/proposals/:id", auth: "super_admin", guard: "requireSuperAdmin", kind: "sync" },
  { ...base, fn: "console-proposals", method: "POST", path: "/api/console/proposals/:id/approve", auth: "super_admin", guard: "requireRecentSuperAdmin", kind: "sync", costly: true, requestChecks: true, recentSignIn: true },
  { ...base, fn: "console-proposals", method: "POST", path: "/api/console/proposals/:id/reject", auth: "super_admin", guard: "requireConsoleWrite", kind: "sync", requestChecks: true },
];

/** Function files that carry a rate-limit rule. The Free plan allows 2 (D3). */
export function rateLimitedFunctions(endpoints: readonly Endpoint[] = ENDPOINTS): string[] {
  return [...new Set(endpoints.filter((e) => e.rateLimitRule).map((e) => e.fn))].sort();
}

/** Function files that must call a guard first (everything except public routes). */
export function guardedFunctions(endpoints: readonly Endpoint[] = ENDPOINTS): string[] {
  return [...new Set(endpoints.filter((e) => e.auth !== "public").map((e) => e.fn))].sort();
}

/** The guards a function file may use as its first awaited call (one per route it serves). */
export function guardsFor(fn: string, endpoints: readonly Endpoint[] = ENDPOINTS): Guard[] {
  return [...new Set(endpoints.filter((e) => e.fn === fn).map((e) => e.guard))].sort();
}
