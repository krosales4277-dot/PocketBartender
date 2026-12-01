/// <reference types="vite/client" />
// The one browser auth client for Pocket Bartender (D7, docs/06-auth-and-roles.md §4).
//
// * Only the public project URL and publishable key (VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY).
//   Never a secret or service key: readBrowserConfig() refuses any key that isn't a publishable key.
// * PKCE flow, session in localStorage (supabase-js default storage). Tokens travel only in the
//   Authorization header of our own /api/* calls, never in URLs.
// * Returns null when the public config is missing (Deploy Previews without Supabase, D8 #8): screens then
//   show "Sign-in isn't set up yet" instead of failing.
//
// Why @supabase/auth-js and not createClient() from @supabase/supabase-js: the browser only needs Auth
// (roles are read by our functions, not the browser), auth-js is half the bundle size, and supabase-js's
// bundle contains the literal secret-key prefix in its key-format check, which our dist secret grep
// (scripts/check-secrets.mjs) rightly fails on. The options below mirror what createClient() passes to
// the auth client in supabase-js 2.119.2 (src/SupabaseClient.ts _initSupabaseAuthClient).
import { AuthClient, type GoTrueClient, type Session } from "@supabase/auth-js";

/** The browser auth client type (AuthClient is a value alias of GoTrueClient in auth-js). */
export type BrowserAuth = GoTrueClient;

export interface BrowserAuthConfig {
  url: string;
  publishableKey: string;
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1"]);

/** Validate the public build-time config. Pure; unit-tested. Returns null when unset or unusable. */
export function readBrowserConfig(env: Record<string, unknown>): BrowserAuthConfig | null {
  // Forgive spaces or quotes pasted around the values in the Netlify UI.
  const tidy = (v: unknown): unknown => (typeof v === "string" ? v.trim().replace(/^["']|["']$/g, "").trim() : v);
  const rawUrl = tidy(env.VITE_SUPABASE_URL);
  const key = tidy(env.VITE_SUPABASE_PUBLISHABLE_KEY);
  if (typeof rawUrl !== "string" || typeof key !== "string" || !rawUrl.trim() || !key.trim()) return null;
  let url: URL;
  try { url = new URL(rawUrl.trim()); } catch { return null; }
  const secure = url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
  if (!secure || url.pathname.replace(/\/+$/, "") !== "" || url.search || url.hash || url.username) return null;
  if (!isPublishableKey(key.trim())) return null;
  return { url: url.origin, publishableKey: key.trim() };
}

/** Accept only a publishable key (sb_publishable_…) or a legacy anon JWT. Anything else could be a secret. */
export function isPublishableKey(key: string): boolean {
  if (/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)) return true;
  const parts = key.split(".");
  if (parts.length !== 3 || !parts[1]) return false;
  try {
    const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"))) as { role?: unknown };
    return payload.role === "anon";
  } catch { return false; }
}

let client: BrowserAuth | null | undefined;

/** The shared auth client, or null when sign-in isn't configured for this build. */
export function getAuth(): BrowserAuth | null {
  if (client !== undefined) return client;
  const cfg = readBrowserConfig({
    VITE_SUPABASE_URL: import.meta.env.VITE_SUPABASE_URL,
    VITE_SUPABASE_PUBLISHABLE_KEY: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  });
  client = cfg ? createAuthClient(cfg) : null;
  return client;
}

export function isAuthConfigured(): boolean {
  return getAuth() !== null;
}

function createAuthClient(cfg: BrowserAuthConfig): BrowserAuth {
  const ref = new URL(cfg.url).hostname.split(".")[0] ?? "local";
  return new AuthClient({
    url: `${cfg.url}/auth/v1`,
    headers: { Authorization: `Bearer ${cfg.publishableKey}`, apikey: cfg.publishableKey },
    storageKey: `sb-${ref}-auth-token`, // same key supabase-js would use
    autoRefreshToken: true,
    persistSession: true,
    // Our /auth/callback page exchanges the code itself; no other page should act on ?code= in its URL.
    detectSessionInUrl: false,
    flowType: "pkce",
  });
}

/** Current session (refreshed if needed), or null. For UI only: functions never trust this. */
export async function getSession(): Promise<Session | null> {
  const auth = getAuth();
  if (!auth) return null;
  const { data, error } = await auth.getSession();
  return error ? null : data.session;
}

/** Access token for `Authorization: Bearer` on our own /api/* calls, or null when signed out. */
export async function getAccessToken(): Promise<string | null> {
  return (await getSession())?.access_token ?? null;
}

// Only used to normalise paths ("/api/x/../y") the way fetch() will; never contacted.
const PATH_BASE = "https://same-origin.invalid";

/** Normalised pathname of a same-origin /api/* path, or null for anything else (other hosts, "//x", "\\x"). */
export function apiPathname(path: string): string | null {
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("\\")) return null;
  let url: URL;
  try { url = new URL(path, PATH_BASE); } catch { return null; }
  if (url.origin !== PATH_BASE || !url.pathname.startsWith("/api/")) return null;
  return url.pathname;
}

/**
 * Public, cached endpoints (D8 #4): the token is never sent there. It isn't needed, it would leak a credential
 * into a request that shared caches may see, and the server ignores it anyway.
 */
export function isPublicApiPath(path: string): boolean {
  const p = apiPathname(path);
  return p !== null && (p === "/api/drinks" || p.startsWith("/api/drinks/"));
}

export interface ApiFetchDeps {
  getToken: () => Promise<string | null>;
  fetch: typeof fetch;
}

/**
 * fetch() for our own /api/* routes. Signed-in routes get the caller's access token in `Authorization: Bearer`;
 * public /api/drinks/* gets no Authorization header at all. Only same-origin relative /api/* paths are accepted,
 * so the token can never be sent to another host. 401 = sign in again; 403 = no access.
 */
export async function apiFetch(path: string, init: RequestInit = {}, deps: Partial<ApiFetchDeps> = {}): Promise<Response> {
  if (apiPathname(path) === null) throw new Error("apiFetch only calls /api/* on this site");
  const doFetch = deps.fetch ?? fetch;
  const headers = new Headers(init.headers);
  headers.delete("Authorization"); // only this function decides whether a token goes out
  if (!isPublicApiPath(path)) {
    const token = await (deps.getToken ?? getAccessToken)();
    if (token) headers.set("Authorization", `Bearer ${token}`);
  }
  return doFetch(path, { ...init, headers, credentials: "same-origin" });
}

/** Sign out on this device only (the default scope would sign out every device). */
export async function signOutHere(): Promise<void> {
  await getAuth()?.signOut({ scope: "local" });
}
