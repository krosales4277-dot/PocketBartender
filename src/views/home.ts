import { h } from "../lib/dom";
import { AGE_NOTICE_TEXT, markAgeNoticeSeen, shouldShowAgeNotice } from "../lib/age-notice";

function storage(): Storage | null {
  try { return window.localStorage; } catch { return null; }
}

export function homeView(): HTMLElement {
  const root = h("div", {});
  root.append(
    h("h1", { tabindex: "-1" }, "Pocket Bartender"),
    h("p", { class: "lede" }, "Snap what you have and find the best drinks you can make with it."),
  );

  if (shouldShowAgeNotice(storage())) {
    const dismiss = h("button", { type: "button", class: "btn btn-secondary" }, "Got it");
    const notice = h("section", { class: "card", "aria-labelledby": "age-notice-title" },
      h("h2", { id: "age-notice-title" }, "Before you start"),
      h("p", {}, AGE_NOTICE_TEXT),
      dismiss,
    );
    dismiss.addEventListener("click", () => {
      markAgeNoticeSeen(storage());
      notice.remove();
      root.querySelector("h1")?.focus();
    });
    root.append(notice);
  }

  root.append(
    h("section", { class: "card", "aria-labelledby": "status-title" },
      h("span", { class: "badge" }, "Coming soon"),
      h("h2", { id: "status-title" }, "We're still setting up the bar"),
      h("p", {}, "This first version is the app's frame. Reading photos, suggesting drinks and saving your bar are being built next."),
      h("p", { class: "muted" }, "No tracking. Nothing is collected unless you create an account."),
      h("div", { class: "actions" },
        h("a", { class: "btn btn-primary", href: "/snap" }, "See what Snap will do"),
        h("a", { class: "btn btn-secondary", href: "/settings#install" }, "How to install"),
      ),
    ),
  );
  return root;
}
