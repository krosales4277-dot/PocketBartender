import { h } from "../lib/dom";

export function barView(): HTMLElement {
  return h("div", {},
    h("h1", { tabindex: "-1" }, "My bar"),
    h("p", { class: "lede" }, "The bottles and mixers you have at home."),
    h("section", { class: "card", "aria-labelledby": "bar-empty" },
      h("span", { class: "badge" }, "Coming soon"),
      h("h2", { id: "bar-empty" }, "Your bar is empty for now"),
      h("p", {}, "Soon you'll be able to save what you have, so you only snap once. Your bar will stay on this phone."),
      h("div", { class: "actions" }, h("a", { class: "btn btn-secondary", href: "/snap" }, "See what Snap will do")),
    ),
  );
}
