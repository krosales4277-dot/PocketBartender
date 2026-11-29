// First-launch welcome / age card (visual-spec 4.11): a centred modal with one button, Continue. Escape and the backdrop don't dismiss it.
import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { AGE_NOTICE_TEXT, markAgeNoticeSeen, shouldShowAgeNotice } from "../lib/age-notice";
import { COPY } from "./copy";

const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };

export const shouldWelcome = (): boolean => shouldShowAgeNotice(store());

export function openWelcome(returnFocus?: HTMLElement | null): void {
  if (document.querySelector("dialog[open]")) return;
  const cont = h("button", { type: "button", class: "btn btn-primary btn-block" }, COPY.firstRunButton);
  const title = h("h2", { id: "welcome-title", tabindex: "-1" }, COPY.firstRunTitle);
  const dialog = h("dialog", { class: "welcome", "aria-modal": "true", "aria-labelledby": "welcome-title" },
    h("div", { class: "welcome-icon" }, svgIcon("glass", "l")), title, h("div", { class: "deco-rule", "aria-hidden": "true" }),
    h("p", {}, AGE_NOTICE_TEXT), cont);
  dialog.addEventListener("cancel", (e) => e.preventDefault());
  cont.addEventListener("click", () => { markAgeNoticeSeen(store()); dialog.close(); });
  dialog.addEventListener("close", () => { dialog.remove(); (returnFocus?.isConnected ? returnFocus : document.querySelector<HTMLElement>("main h1"))?.focus(); });
  document.body.append(dialog);
  dialog.showModal();
  title.focus();
}
