// /console: the "Agents" list (app-flows §10.1–10.2, visual-spec 4.17).
import { h } from "../../lib/dom";
import { AgentsResponse, type AgentCard } from "../../shared/contracts/console";
import { getJson } from "./api";
import { COPY } from "./copy";
import { button, failureCard, ic, statusCard } from "./ui";

export type PageCtx = { root: HTMLElement; signal: AbortSignal; rerender: () => void; signIn: () => void };

let cachedAgents: AgentCard[] | null = null;

/** Agents, fetched once per page load (also used by the chat page for the name). */
export async function loadAgents(signal: AbortSignal): Promise<Awaited<ReturnType<typeof getJson<typeof AgentsResponse>>>> {
  if (cachedAgents) return { ok: true, data: { version: 1, agents: cachedAgents } };
  const r = await getJson("/api/console/agents", AgentsResponse, signal);
  if (r.ok) cachedAgents = r.data.agents;
  return r;
}

export function knowledgeCounts(files: readonly string[]): { notes: number; examples: number } {
  return {
    notes: files.filter((f) => /\/docs\//.test(f)).length,
    examples: files.filter((f) => /\/examples\//.test(f)).length,
  };
}

let uid = 0;
const nextId = (p: string) => `${p}-${++uid}`;

function agentCard(a: AgentCard): HTMLElement {
  const personalityId = nextId("con-pers");
  const knowId = nextId("con-know");
  const card = h("article", { class: "con-agent", "data-agent": a.id });
  const link = h("a", { href: `/console/agents/${a.id}`, class: "con-agent-name" }, a.firstName);
  const role = h("p", { class: "con-agent-role" }, a.role);
  const model = h("p", { class: "con-agent-model" }, h("span", { class: "con-caps" }, COPY.model), " ", h("code", {}, a.modelLabel));

  const pers = h("p", { class: "con-agent-personality con-clamp", id: personalityId }, a.personality || "—");
  const more = button(COPY.more, "text", () => {
    const open = more.getAttribute("aria-expanded") === "true";
    more.setAttribute("aria-expanded", String(!open));
    pers.classList.toggle("con-clamp", open);
    more.firstChild?.replaceWith(document.createTextNode(open ? COPY.more : COPY.less));
  }, { "aria-expanded": "false", "aria-controls": personalityId, class: "con-btn con-btn-text con-above" });
  more.append(ic("chevronDown"));

  let knowledge: HTMLElement;
  if (a.knowledgeFiles.length === 0) {
    knowledge = h("p", { class: "con-muted" }, COPY.noKnowledge);
  } else {
    const { notes, examples } = knowledgeCounts(a.knowledgeFiles);
    const list = h("ul", { class: "con-know-list", id: knowId, hidden: true },
      ...a.knowledgeFiles.map((f) => h("li", {}, f.split("/").slice(2).join("/"))));
    const toggle = button(COPY.knowledge(notes, examples), "text", () => {
      const open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      list.hidden = open;
    }, { "aria-expanded": "false", "aria-controls": knowId, class: "con-btn con-btn-text con-above" });
    toggle.append(ic("chevronDown"));
    knowledge = h("div", {}, toggle, list);
  }

  card.append(
    h("h2", { class: "con-agent-heading" }, link),
    role,
    model,
    h("div", { class: "con-agent-section" }, h("span", { class: "con-caps" }, COPY.personality), pers, more),
    knowledge,
  );
  if (a.skills.length) card.append(h("p", { class: "con-muted con-small" }, COPY.skills(a.skills.length)));
  return card;
}

export async function renderAgents(ctx: PageCtx): Promise<void> {
  const { root, signal } = ctx;
  const title = h("h1", { tabindex: "-1" }, COPY.title);
  const body = h("div", { class: "con-body" }, statusCard({ variant: "checking", title: COPY.checking }));
  root.replaceChildren(h("header", { class: "con-head" }, title, h("p", { class: "con-lede" }, COPY.sub)), body);
  title.focus();

  const r = await loadAgents(signal);
  if (signal.aborted) return;
  if (!r.ok) {
    body.replaceChildren(failureCard(r.failure, ctx.rerender, ctx.signIn));
    return;
  }
  const agents = r.data.agents;
  if (agents.length === 0) {
    body.replaceChildren(statusCard({ variant: "empty", title: COPY.empty }));
    return;
  }
  const live = h("p", { class: "visually-hidden", role: "status", "aria-live": "polite" });
  const filter = h("input", { type: "search", class: "con-input", id: "con-filter", autocomplete: "off" });
  const grid = h("div", { class: "con-grid" });
  const cards = agents.map((a) => ({ a, el: agentCard(a) }));
  grid.append(...cards.map((c) => c.el));
  filter.addEventListener("input", () => {
    const q = filter.value.trim().toLowerCase();
    let n = 0;
    for (const c of cards) {
      const match = !q || c.a.firstName.toLowerCase().includes(q) || c.a.role.toLowerCase().includes(q) || c.a.id.includes(q);
      c.el.hidden = !match;
      if (match) n++;
    }
    live.textContent = COPY.shown(n);
  }, { signal });
  body.replaceChildren(
    h("div", { class: "con-filter" }, h("label", { for: "con-filter" }, COPY.filter), filter),
    live,
    grid,
  );
}
