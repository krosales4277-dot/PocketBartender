import { h } from "../lib/dom";

export function notFoundView(): HTMLElement {
  return h("div", {},
    h("h1", { tabindex: "-1" }, "Page not found"),
    h("p", { class: "lede" }, "We couldn't find that page."),
    h("a", { class: "btn btn-primary", href: "/" }, "Go to Home"),
  );
}
