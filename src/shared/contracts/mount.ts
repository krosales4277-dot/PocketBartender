// Interfaces main.ts calls for modules that own a whole screen and load lazily (own chunk).
// Console: exported by the agent-console module as `mountConsole`; auth screens: by the auth module as
// `mountAuth`. main.ts does `const { mountConsole } = await import(...)` on /console only, so the
// console code never loads for other people. The server still checks super_admin on every call.

/** Called when the route is left; remove listeners, abort fetches and streams. */
export type Unmount = () => void;

/**
 * Render into `el` (already empty, inside <main>). Read the current path from `location` if needed
 * (mountAuth serves /auth/callback, /auth/confirm and /auth/reset). Put focus on the page's <h1>.
 */
export type Mount = (el: HTMLElement) => void | Unmount | Promise<void | Unmount>;

export interface ConsoleModule { mountConsole: Mount }
export interface AuthModule { mountAuth: Mount }
