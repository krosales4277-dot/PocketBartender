// App chrome: sticky glass header (Back, title, Help), offline banner, footer link row, 5-tab bar, toast area, live region.
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { TABS } from "../lib/routes";
import { installState } from "../install";
import { COPY } from "./copy";
import { buildHeaderAccount } from "./header-account";

export interface Shell {
  header: HTMLElement; back: HTMLAnchorElement; title: HTMLElement;
  auth: HTMLElement; banner: HTMLElement; tabbar: HTMLElement; tabLinks: HTMLAnchorElement[];
  toasts: HTMLElement; update: HTMLElement; announcer: HTMLElement;
}

const TAB_ICON: Record<string, string> = { home: "home", snap: "camera", bar: "bottle", favourites: "heart", settings: "cog" };

export function buildShell(): Shell {
  const back = h("a", { class: "icon-btn back-btn", href: "/", hidden: true }, svgIcon("chevron-back", "l"));
  const title = h("p", { class: "topbar-title" }, "Pocket Bartender");
  const help = h("a", { class: "icon-btn help-btn", href: "/how-it-works", "aria-label": "How it works" }, svgIcon("help", "l"));
  const authSlot = buildHeaderAccount();
  const header = h("header", { class: "topbar" }, h("div", { class: "topbar-slot" }, back), title, h("div", { class: "topbar-actions" }, authSlot.el, help));
  const banner = h("div", { class: "offline-banner", hidden: true }, svgIcon("cloud-off", "s"), h("p", {}, COPY.offline));
  const tabbar = h("nav", { class: "tabbar", "aria-label": "Main" });
  const tabLinks = TABS.map((t) => {
    const a = h("a", { href: t.path, "data-route": t.id }, svgIcon(TAB_ICON[t.id] ?? "home", "l"), h("span", {}, t.tabLabel));
    tabbar.append(a);
    return a;
  });
  const update = h("div", { class: "toast", role: "status", hidden: true }, h("p", {}, ""), h("button", { type: "button", class: "toast-action", hidden: true }, ""));
  const toasts = h("div", { class: "toasts" }, update);
  const announcer = h("div", { class: "visually-hidden", role: "status", "aria-live": "polite", id: "announcer" });
  return { header, back, title, auth: authSlot.el, banner, tabbar, tabLinks, toasts, update, announcer };
}

/** Footer link row, same order on every screen (WCAG 3.2.6): How it works, Resources, Install app (hidden once installed). */
export function footerLinks(): HTMLElement {
  const nav = h("nav", { class: "footer-links", "aria-label": "Help and information" },
    h("a", { href: "/how-it-works" }, "How it works"), h("span", { "aria-hidden": "true" }, "·"), h("a", { href: "/resources" }, "Resources"));
  if (installState().help !== "installed") nav.append(h("span", { "aria-hidden": "true" }, "·"), h("a", { href: "/settings#install" }, "Install app"));
  return nav;
}
