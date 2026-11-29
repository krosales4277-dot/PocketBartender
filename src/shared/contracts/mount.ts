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
