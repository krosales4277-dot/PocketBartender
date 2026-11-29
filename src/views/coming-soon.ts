import { h } from "../lib/dom";

/** Honest placeholder for routes whose screens aren't built yet. */
export function comingSoonView(title: string): HTMLElement {
  return h("div", {},
    h("h1", { tabindex: "-1" }, title),
    h("section", { class: "card" },
      h("span", { class: "badge" }, "Coming soon"),
      h("p", {}, "This screen isn't ready yet."),
      h("div", { class: "actions" }, h("a", { href: "/", class: "btn btn-primary" }, "Go to Home")),
    ));
}
