// In-app navigation. main.ts renders on the "pb:navigate" event and on popstate.
// Each pushState records the title of the screen we came from, so Back can say "Back to Favourites".
export const NAVIGATE_EVENT = "pb:navigate";

let currentTitle = "Home";
export const setCurrentTitle = (t: string): void => { currentTitle = t; };
export const getCurrentTitle = (): string => currentTitle;

export interface NavState { from?: string }

export function navigate(path: string, opts: { replace?: boolean } = {}): void {
  const here = window.location.pathname + window.location.search + window.location.hash;
  if (path !== here) {
    const state: NavState = { from: currentTitle };
    if (opts.replace) history.replaceState(state, "", path);
    else history.pushState(state, "", path);
  }
  window.dispatchEvent(new Event(NAVIGATE_EVENT));
}

/** Title of the screen the person came from within the app, if known. */
export function previousTitle(): string | null {
  const s = history.state as NavState | null;
  return typeof s?.from === "string" ? s.from : null;
}
