// Theme: follows the OS by default; Settings can force light or dark with data-theme on <html> (visual-spec section 6).
export type Theme = "system" | "light" | "dark";
export const THEME_KEY = "pb.theme";

function ls(): Storage | null { try { return window.localStorage; } catch { return null; } }

export function getTheme(): Theme {
  const v = ls()?.getItem(THEME_KEY);
  return v === "light" || v === "dark" ? v : "system";
}

export function applyTheme(theme: Theme): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
}

export function setTheme(theme: Theme): void {
  try { if (theme === "system") ls()?.removeItem(THEME_KEY); else ls()?.setItem(THEME_KEY, theme); } catch { /* storage blocked: applies for this session only */ }
  applyTheme(theme);
}
