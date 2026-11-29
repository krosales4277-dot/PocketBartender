import { h } from "../lib/dom";
import { svgIcon } from "../lib/sprite";
import { ARTICLES } from "../content/articles";
import { externalLink, linkButton } from "./components";
import { COPY } from "./copy";
import type { View } from "./types";

export const howItWorksView: View = () => {
  const steps: [string, string, string][] = [
    ["camera", "Snap or type.", "Take a photo of what you have, or type it in."],
    ["check", "Check the list.", "Remove anything wrong and add what we missed."],
    ["glass", "See what you can make.", "Drinks you can make now come first, with a score out of 100."],
    ["leaf", "Make it.", "Follow the recipe, and try a mocktail any time."],
  ];
  return h("div", {},
    h("h1", { tabindex: "-1" }, "How it works"),
    h("ol", { class: "how-steps" }, ...steps.map(([ic, a, b]) => h("li", {}, svgIcon(ic, "l"), h("div", {}, h("strong", {}, a), " ", b)))),
    h("section", { class: "section", "aria-labelledby": "how-detail" },
      h("h2", { id: "how-detail" }, "Behind the scenes"),
      h("p", {}, "A photo is sent once to be read by Claude, which lists the ingredients it can see. You check the list. Then we ask TheCocktailDB for recipes that use them and score each one against your bar, from 0 to 100. Recipes are never made up: they come only from TheCocktailDB."),
      h("p", {}, "Reading photos needs a free account, so we can keep the service fair for everyone: up to 30 photos a day each. Typing ingredients never needs one. The owner of the app has a private Agents page for improving it.")),
    h("section", { class: "section", "aria-labelledby": "how-not" },
      h("h2", { id: "how-not" }, "What we don't do"),
      h("p", {}, "We don't save your photo. We never ask for your location. Mocktails are one tap away.")),
    linkButton("Resources", "/resources", "btn btn-secondary"));
};

interface Group { title: string; links: { text: string; url: string; note: string }[] }
export const RESOURCE_GROUPS: Group[] = [
  { title: "Data and images", links: [
    { text: "TheCocktailDB", url: "https://www.thecocktaildb.com/", note: "Every recipe and picture comes from here." },
    { text: "TheCocktailDB API", url: "https://www.thecocktaildb.com/api.php", note: "How the recipe data is shared." },
  ] },
  { title: "Technique articles", links: ARTICLES.map((a) => ({ text: a.title, url: a.url, note: a.publisher })) },
  { title: "Guide", links: [
    { text: "Guide", url: "https://mcp-api.netlify.app/guide/", note: "A guide to this project's tools." },
    { text: "mcp-api.netlify.app", url: "https://mcp-api.netlify.app/", note: "The project's API site." },
  ] },
  { title: "Standards and docs", links: [
    { text: "IBA official cocktails", url: "https://iba-world.com/cocktails/all-cocktails/", note: "The list of classics." },
    { text: "Apple Human Interface Guidelines", url: "https://developer.apple.com/design/human-interface-guidelines/", note: "How the app is designed." },
    { text: "WCAG 2.2", url: "https://www.w3.org/TR/WCAG22/", note: "The accessibility rules we follow." },
    { text: "Netlify docs", url: "https://docs.netlify.com/", note: "Where the app is hosted." },
    { text: "Supabase Auth docs", url: "https://supabase.com/docs/guides/auth", note: "How sign-in works." },
    { text: "Claude docs", url: "https://docs.claude.com/", note: "The model that reads your photo." },
  ] },
  { title: "Project", links: [
    { text: "Source code on GitHub", url: "https://github.com/krosales4277-dot/PocketBartender", note: "Open the repository." },
  ] },
];

export const resourcesView: View = () => h("div", {},
  h("h1", { tabindex: "-1" }, "Resources"),
  h("p", { class: "lede" }, "Links to the sites and tools behind Pocket Bartender. They open the publisher's site; we don't copy their articles."),
  navigator.onLine ? null : h("p", { class: "muted" }, "Links need internet."),
  ...RESOURCE_GROUPS.map((g, i) => h("section", { class: "section", "aria-labelledby": `res-${i}` },
    h("h2", { id: `res-${i}` }, g.title),
    h("ul", { class: "link-list" }, ...g.links.map((l) => h("li", {}, externalLink(l.text, l.url, COPY.opensBrowser), h("span", { class: "muted small block" }, l.note)))))));
