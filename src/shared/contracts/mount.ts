// Interfaces main.ts calls for modules that own a whole screen and load lazily (own chunk).
// Console: the agent-console module (under src/pages/console/) exports `mountConsole`; it serves
// /console, /console/agents/:id and /console/proposals/:id. Auth landing pages: src/auth exports
// `mountAuthPage` for /auth/callback, /auth/confirm and /auth/reset. The sign-in SHEET stays
// `mountAuth` in src/auth; it is a component with its own options, not a Mount.
// main.ts does `const { mountConsole } = await import(...)` on /console* only, so the console code never
// loads for other people. The server still checks super_admin on every call.

/** Called when the route is left; remove listeners, abort fetches and streams. */
export type Unmount = () => void;

/**
 * Render into `el` (already empty, inside <main>). Read the current path from `location` if needed.
 * Put focus on the page's <h1>. Return an Unmount (sync or async).
 */
export type Mount = (el: HTMLElement) => Unmount | Promise<Unmount>;

export interface ConsoleModule { mountConsole: Mount }
export interface AuthModule { mountAuthPage: Mount }

/**
 * One event any screen (e.g. the Agents page) dispatches on `window` to ask the app shell to open the
 * sign-in sheet. Cancelable: the shell calls `preventDefault()` to say it handled it, then calls
 * `done(signedIn)` exactly once when the sheet closes. Reasons map to sheet modes in the shell:
 * "reauth" → "Confirm it's you" (email read-only); "expired" → sign-in with the session-expired line;
 * "agents" → sign-in with the Agents reason line.
 */
export const OPEN_SIGN_IN_EVENT = "pb:open-sign-in";
export interface OpenSignInDetail {
  reason: "agents" | "reauth" | "expired";
  returnFocus: () => HTMLElement | null;
  done: (signedIn: boolean) => void;
}
