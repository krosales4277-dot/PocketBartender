import { h } from "../lib/dom";
import { AGE_NOTICE_TEXT } from "../lib/age-notice";
import { accountSection } from "./account";
import { installState, onInstallChange, promptInstall } from "../install";

let stopListening: (() => void) | null = null;

function installSection(): HTMLElement {
  const status = h("div", {});
  const button = h("button", { type: "button", class: "btn btn-primary", hidden: true }, "Install Pocket Bartender");
  button.addEventListener("click", () => { void promptInstall(); });

  const render = () => {
    const { help, canPrompt } = installState();
    button.hidden = !canPrompt;
    status.replaceChildren();
    if (help === "installed") {
      status.append(h("p", {}, "Pocket Bartender is installed on this device."));
    } else if (help === "ios-instructions") {
      status.append(
        h("p", {}, "On iPhone and iPad:"),
        h("ol", { class: "steps" },
          h("li", {}, "Tap the Share button in your browser."),
          h("li", {}, "Choose Add to Home Screen."),
          h("li", {}, "Tap Add."),
        ),
        h("p", { class: "muted small" }, "Works in Safari, and in Chrome, Edge and Firefox on iOS 16.4 or later."),
      );
    } else if (!canPrompt) {
      status.append(h("p", {}, "Open your browser's menu and choose Install app or Add to Home screen."));
    } else {
      status.append(h("p", {}, "Add Pocket Bartender to your home screen so it opens like an app."));
    }
  };
  render();
  stopListening?.(); // only the latest Settings view listens
  stopListening = onInstallChange(render);
  return h("section", { class: "card", id: "install", "aria-labelledby": "install-title" },
    h("h2", { id: "install-title" }, "Install the app"), status, button);
}

export function settingsView(): HTMLElement {
  return h("div", {},
    h("h1", { tabindex: "-1" }, "Settings"),
    accountSection(),
    installSection(),
    h("section", { class: "card", "aria-labelledby": "about-title" },
      h("h2", { id: "about-title" }, "About"),
      h("p", {}, AGE_NOTICE_TEXT),
      h("p", { class: "muted" }, "Recipes will come from TheCocktailDB. We never make up recipes or measures."),
    ),
    h("section", { class: "card", "aria-labelledby": "privacy-title" },
      h("h2", { id: "privacy-title" }, "Privacy"),
      h("p", {}, "The app has no tracking. If you create an account, we keep only your email address and sign-in details, to let you sign in."),
    ),
  );
}
