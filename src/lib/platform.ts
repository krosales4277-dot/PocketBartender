// Platform detection for install help. Pure: unit-tested in tests/unit/platform.test.ts.
export interface NavLike {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  standalone?: boolean;
}

/** iPhone, iPod, or iPad (iPadOS reports itself as a Mac with touch). */
export function isIOS(nav: NavLike): boolean {
  return /iPad|iPhone|iPod/.test(nav.userAgent) || (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
}

/** Installed and launched from the home screen. */
export function isStandalone(displayModeStandalone: boolean, nav: NavLike): boolean {
  return displayModeStandalone || nav.standalone === true;
}

export type InstallHelp = "installed" | "ios-instructions" | "browser-menu";

/** Which install help to show before any beforeinstallprompt event arrives. */
export function installHelpFor(displayModeStandalone: boolean, nav: NavLike): InstallHelp {
  if (isStandalone(displayModeStandalone, nav)) return "installed";
  return isIOS(nav) ? "ios-instructions" : "browser-menu";
}
