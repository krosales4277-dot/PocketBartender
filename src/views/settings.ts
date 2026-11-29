import { h } from "../lib/dom";
import { announce } from "../lib/announce";
import { accountSection } from "./account";
import { installState, onInstallChange, promptInstall } from "../install";
import { applyTheme, getTheme, setTheme, type Theme } from "../lib/theme";
import { loadPrefs, savePrefs } from "../lib/prefs";
import { bar, exportBar, parseBarBackup } from "../lib/bar";
import { favourites, exportFavourites, parseFavouritesBackup } from "../lib/favourites";
import { clearAllData } from "../lib/db";
import { AGE_NOTICE_KEY } from "../lib/age-notice";
import { canUseAgents } from "../lib/api";
import { button, linkButton, openSheet, segmented } from "./components";
import { downloadJson, pickTextFile } from "./files";
import { showToast } from "./toast";
import { openWelcome } from "./welcome";
import { THEME_KEY } from "../lib/theme";
import { COPY } from "./copy";
import type { View } from "./types";

function installHelp(body: HTMLElement, close: () => void): void {
  const { help, canPrompt } = installState();
  if (help === "installed") body.append(h("p", {}, "Pocket Bartender is installed on this device."));
  else if (canPrompt) {
    body.append(h("p", {}, "Tap Install to add Pocket Bartender to your home screen."),
      h("div", { class: "actions" }, button("Install", "btn btn-primary", undefined, () => { void promptInstall().then(close); })));
  } else if (help === "ios-instructions") {
    body.append(h("ol", { class: "steps" }, h("li", {}, "Tap the Share button."), h("li", {}, "Choose Add to Home Screen."), h("li", {}, "Tap Add.")),
      h("p", { class: "muted small" }, "Works from Safari, Chrome, Edge and Firefox on iOS 16.4 and later."));
  } else body.append(h("p", {}, "Use your browser's install option, in the address bar or the menu."));
}

export const settingsView: View = (ctx) => {
  const root = h("div", {});
  const theme = segmented<Theme>("theme", "Theme", [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }], getTheme(), (v) => { setTheme(v); applyTheme(v); announce(`Theme: ${v}`); });
  const status = h("p", { class: "visually-hidden", role: "status" });

  const installRow = h("section", { class: "card", id: "install", "aria-labelledby": "install-title" });
  const installBtn = button("Install app", "btn btn-secondary", "plus");
  installBtn.addEventListener("click", () => { openSheet("Install Pocket Bartender", installHelp, { returnFocus: installBtn }); });
  const paintInstall = () => { installRow.hidden = installState().help === "installed"; };
  installRow.append(h("h2", { id: "install-title" }, "Install the app"), h("p", {}, "Add Pocket Bartender to your home screen so it opens like an app."), installBtn);
  paintInstall();
  ctx.onLeave(onInstallChange(paintInstall));

  const staples = h("input", { type: "checkbox", role: "switch", id: "set-staples", class: "switch-input" });
  const mocks = h("input", { type: "checkbox", role: "switch", id: "set-mock", class: "switch-input" });
  void loadPrefs().then((p) => { staples.checked = p.staples; mocks.checked = p.mocktailsDefault; });
  const save = () => { void savePrefs({ staples: staples.checked, mocktailsDefault: mocks.checked }); };
  staples.addEventListener("change", save);
  mocks.addEventListener("change", save);

  const clear = button("Clear my data", "btn btn-secondary btn-danger", "trash");
  clear.addEventListener("click", () => {
    openSheet("Clear my data", (body, close) => {
      body.append(h("p", {}, COPY.clearConfirm), h("div", { class: "actions" }, button("Clear my data", "btn btn-primary", undefined, () => {
        void clearAllData().then(() => {
          try { window.localStorage.removeItem(AGE_NOTICE_KEY); window.localStorage.removeItem(THEME_KEY); } catch { /* blocked */ }
          bar.reset(); favourites.reset(); applyTheme("system");
          close();
          status.textContent = COPY.clearDone;
          showToast({ kind: "success", text: COPY.clearDone });
        });
      })));
    }, { returnFocus: clear });
  });
  // Import takes our combined backup, or a bar-only / favourites-only file. A bad file changes nothing.
  const importData = button("Import my data", "btn btn-secondary", undefined, () => {
    void pickTextFile().then(async (text) => {
      if (text === null) return;
      let json: unknown = null;
      try { json = JSON.parse(text); } catch { /* handled below */ }
      const root = (json ?? {}) as { bar?: unknown; favourites?: unknown };
      const names = parseBarBackup(JSON.stringify(root.bar ?? json));
      const favs = parseFavouritesBackup(JSON.stringify(root.favourites ?? json));
      if (!names && !favs) { announce(COPY.importBad); showToast({ kind: "error", text: COPY.importBad }); return; }
      await Promise.all([bar.load(), favourites.load()]);
      for (const n of names ?? []) await bar.add(n);
      for (const f of favs ?? []) if (!favourites.has(f.id)) await favourites.put({ id: f.id, savedAt: f.savedAt, recipe: null });
      announce(COPY.importDone);
      showToast({ kind: "success", text: COPY.importDone });
    });
  });
  const agents = h("section", { class: "card", id: "agents-row", hidden: true }, h("h2", {}, "Agents"), h("p", {}, "Chat with the team that builds this app."), linkButton("Open Agents", "/console", "btn btn-secondary"));

  // The Agents row exists only when the server says this person may use the console (200). Anything else hides it.
  const checkAgents = async () => {
    try {
      const { getSession } = await import("../lib/supabase");
      if (!(await getSession())) { agents.hidden = true; return; }
      const ok = await canUseAgents();
      if (ctx.alive()) agents.hidden = !ok;
    } catch { agents.hidden = true; }
  };
  void checkAgents();
  void import("../lib/supabase").then(({ getAuth }) => {
    const sub = getAuth()?.onAuthStateChange(() => { agents.hidden = true; void checkAgents(); });
    if (sub) ctx.onLeave(() => sub.data.subscription.unsubscribe());
  }).catch(() => undefined);

  root.append(h("h1", { tabindex: "-1" }, "Settings"),
    accountSection(),
    h("section", { class: "card", "aria-labelledby": "theme-title" }, h("h2", { id: "theme-title" }, "Appearance"), theme),
    installRow,
    h("section", { class: "card", "aria-labelledby": "drinks-title" }, h("h2", { id: "drinks-title" }, "Drinks"),
      h("label", { class: "switch-row", for: "set-mock" }, h("span", {}, "Mocktails only by default"), mocks),
      h("label", { class: "switch-row", for: "set-staples" }, h("span", {}, COPY.barStaples), staples)),
    h("section", { class: "card", "aria-labelledby": "data-title" }, h("h2", { id: "data-title" }, "Your data"),
      h("div", { class: "actions" },
        button("Export my data", "btn btn-secondary", undefined, () => { void favourites.load().then(() => bar.load()).then(() => downloadJson("pocket-bartender-data.json", { app: "pocket-bartender", bar: exportBar(bar.items()), favourites: exportFavourites(favourites.list()) })); }),
        importData, clear)),
    h("section", { class: "card", "aria-labelledby": "about-title" }, h("h2", { id: "about-title" }, "About"),
      h("ul", { class: "link-list" },
        h("li", {}, h("a", { href: "/how-it-works" }, "How it works")), h("li", {}, h("a", { href: "/resources" }, "Resources"))),
      h("p", { class: "muted" }, "Recipes come only from TheCocktailDB. We never make up recipes or measures."),
      button("Show age notice again", "btn btn-secondary", undefined, () => { openWelcome(null); })),
    h("section", { class: "card", "aria-labelledby": "privacy-title" }, h("h2", { id: "privacy-title" }, "Privacy notice"), h("p", {}, COPY.privacy)),
    agents, status);
  return root;
};
