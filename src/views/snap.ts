import { h } from "../lib/dom";

export function snapView(): HTMLElement {
  return h("div", {},
    h("h1", { tabindex: "-1" }, "Snap"),
    h("p", { class: "lede" }, "Take a photo of your bottles, your fridge or your meal."),
    h("section", { class: "card", "aria-labelledby": "snap-soon" },
      h("span", { class: "badge" }, "Coming soon"),
      h("h2", { id: "snap-soon" }, "Photo reading isn't ready yet"),
      h("p", {}, "When it is, you'll take a photo and we'll list the ingredients we can see. You check and edit the list before we suggest anything."),
      h("p", {}, "You'll always be able to type your ingredients instead of using the camera."),
      h("p", { class: "muted" }, "We won't ask for the camera until you choose to take a photo."),
    ),
  );
}
