// Auth redirect URLs and the landing-page link parser. Pure: unit-tested in tests/unit/auth.test.ts.
// The three paths must be in Supabase → Auth → URL configuration → Redirect URLs, exactly
// (docs/runbooks/supabase-setup.md). Google returns to /auth/callback; email links go to /auth/confirm
// (sign-up) and /auth/reset (password reset).

export const AUTH_PATHS = { callback: "/auth/callback", confirm: "/auth/confirm", reset: "/auth/reset" } as const;
export type AuthPage = keyof typeof AUTH_PATHS;

export function redirectUrl(origin: string, page: AuthPage): string {
  return `${origin}${AUTH_PATHS[page]}`;
}

export function authPageFor(pathname: string): AuthPage | null {
  const p = pathname.replace(/\/+$/, "").toLowerCase();
  for (const [page, path] of Object.entries(AUTH_PATHS) as [AuthPage, string][]) if (p === path) return page;
  return null;
}

/** Email-link types we accept on each page. Anything else is treated as an invalid link. */
const CONFIRM_TYPES = new Set(["signup", "email", "email_change"]);
const RESET_TYPES = new Set(["recovery"]);

export type ParsedLink =
  | { kind: "code"; code: string; flowId: string | null }                       // PKCE code (Google, or email via Supabase's verify page)
  | { kind: "token_hash"; tokenHash: string; type: "signup" | "email" | "email_change" | "recovery" }
  | { kind: "cancelled" }                                                         // person cancelled at Google
  | { kind: "error"; expired: boolean }                                           // Supabase sent an error back
  | { kind: "none" };                                                             // nothing usable in the URL

const TOKENISH = /^[A-Za-z0-9_.~-]{6,2048}$/;

/** Read what Supabase put in the landing URL. Never returns raw error descriptions (we don't show them). */
export function parseAuthLink(href: string, page: AuthPage): ParsedLink {
  const url = new URL(href);
  // Errors can come in the query (PKCE) or in the fragment (implicit / some email errors).
  const params = new URLSearchParams(url.search);
  const frag = new URLSearchParams(url.hash.startsWith("#") ? url.hash.slice(1) : "");
  const get = (k: string) => params.get(k) ?? frag.get(k);

  const error = get("error");
  const errorCode = get("error_code");
  if (error || errorCode) {
    if (page === "callback" && error === "access_denied" && !errorCode?.includes("otp")) return { kind: "cancelled" };
    return { kind: "error", expired: errorCode === "otp_expired" || error === "access_denied" };
  }

  const tokenHash = params.get("token_hash");
  const type = params.get("type") ?? "";
  if (tokenHash && page !== "callback") {
    const allowed = page === "reset" ? RESET_TYPES : CONFIRM_TYPES;
    if (!TOKENISH.test(tokenHash) || !allowed.has(type)) return { kind: "error", expired: false };
    return { kind: "token_hash", tokenHash, type: type as "signup" | "email" | "email_change" | "recovery" };
  }

  const code = params.get("code");
  if (code) {
    if (!TOKENISH.test(code)) return { kind: "error", expired: false };
    const flowId = params.get("sb_flow_id");
    return { kind: "code", code, flowId: flowId && TOKENISH.test(flowId) ? flowId : null };
  }
  return { kind: "none" };
}

/**
 * Only same-site app paths may be used as the "go back to" target after sign-in. The raw value AND its
 * percent-decoded form are checked, so "/%2F/evil", "/%5Cevil" or "/%09/evil" can't turn into "//evil" later.
 */
export function safeNextPath(value: unknown): string {
  if (typeof value !== "string" || value.length > 200) return "/";
  let decoded: string;
  try { decoded = decodeURIComponent(value); } catch { return "/"; }
  for (const v of [value, decoded]) {
    if (!v.startsWith("/") || v.startsWith("//") || v.includes("\\")) return "/";
    // Control characters (tab, newline…) are stripped by the URL parser, so "/\t/evil" would become "//evil".
    if ([...v].some((c) => c.charCodeAt(0) < 0x20 || c === "\u007f")) return "/";
    const lower = v.toLowerCase(); // authPageFor() matches case-insensitively, so refuse "/AUTH/…" too
    if (lower.startsWith("/auth/") || lower.startsWith("/api/")) return "/";
  }
  return value;
}

const NEXT_KEY = "pb.auth.next";

/** Remember where to return after a Google round trip (same tab, so sessionStorage survives). */
export function rememberNext(storage: Pick<Storage, "setItem">, path: string): void {
  try { storage.setItem(NEXT_KEY, safeNextPath(path)); } catch { /* storage blocked: fall back to "/" */ }
}

export function takeNext(storage: Pick<Storage, "getItem" | "removeItem">): string {
  try {
    const v = storage.getItem(NEXT_KEY);
    storage.removeItem(NEXT_KEY);
    return safeNextPath(v);
  } catch { return "/"; }
}
