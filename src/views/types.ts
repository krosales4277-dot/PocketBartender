// What every screen gets from the shell.
export interface ViewCtx {
  /** Route title (Home, Snap, ...). */
  title: string;
  /** Current pathname, normalised. */
  path: string;
  /** True once the view has been replaced; async work should stop touching the DOM. */
  alive(): boolean;
  /** Run `fn` when the person leaves this screen (remove listeners, abort fetches, revoke object URLs). */
  onLeave(fn: () => void): void;
  /** True when this is the very first screen of the session (used for the /results reload line). */
  firstLoad: boolean;
}
export type View = (ctx: ViewCtx) => HTMLElement;
