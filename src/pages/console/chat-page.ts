// /console/agents/:id: chat with one agent (app-flows §10.3, visual-spec 4.12).
// History lives here in memory (per agent, for this page load) and is sent whole each turn, trimmed oldest
// first to the contract limits. The reply streams as SSE ChatEvents; agent text is rendered as TEXT only.
import { h } from "../../lib/dom";
import {
  MAX_CHAT_HISTORY_BYTES, MAX_CHAT_MESSAGE_BYTES, MAX_CHAT_MESSAGES, ProposalResponse, parseSseFrame, utf8Bytes,
  type AgentCard, type ChatEvent, type ChatMessage,
} from "../../shared/contracts/console";
import { failureFromThrow, failureOf, getJson, postConsole, type Failure } from "./api";
import { loadAgents, type PageCtx } from "./agents-page";
import { COPY } from "./copy";
import { countChanges, diffLines, visible } from "./diff";
import { button, failureCard, ic, requestSignIn, statusCard, statusChip, trackHeight } from "./ui";

type Item =
  | { kind: "user"; text: string }
  /** note "failed": the request failed before any reply; text stays "" so nothing enters the history. */
  | { kind: "agent"; text: string; note?: "stopped" | "cutoff" | "declined" | "continuing" | "failed" }
  | { kind: "tool"; name: string; status: "running" | "done" | "error"; label: string }
  | { kind: "proposal"; id: string };

type Session = { history: ChatMessage[]; items: Item[]; draft: string };
const sessions = new Map<string, Session>();

function session(id: string): Session {
  let s = sessions.get(id);
  if (!s) {
    s = { history: [], items: [], draft: "" };
    sessions.set(id, s);
  }
  return s;
}

/** Prefill the composer for an agent (e.g. "Ask the agent to update it" after a conflict). */
export function setChatDraft(agentId: string, text: string): void {
  session(agentId).draft = text;
}

/** Oldest-first trim to the contract limits; starts on a user turn. Null if the newest message alone is too long. */
export function trimHistory(history: readonly ChatMessage[]): ChatMessage[] | null {
  const out: ChatMessage[] = [];
  let total = 0;
  for (let i = history.length - 1; i >= 0 && out.length < MAX_CHAT_MESSAGES; i--) {
    const m = history[i];
    if (!m) break;
    const b = utf8Bytes(m.content);
    if (b > MAX_CHAT_MESSAGE_BYTES || total + b > MAX_CHAT_HISTORY_BYTES) {
      if (out.length === 0) return null;
      break;
    }
    total += b;
    out.unshift(m);
  }
  while (out.length && out[0]?.role !== "user") out.shift();
  return out.length ? out : null;
}

const ANNOUNCE_MS = 1500;

function lastUserIndex(items: readonly Item[]): number {
  for (let i = items.length - 1; i >= 0; i--) if (items[i]?.kind === "user") return i;
  return -1;
}
const COUNTER_FROM = MAX_CHAT_MESSAGE_BYTES - 4 * 1024;

export async function renderChat(ctx: PageCtx, agentId: string): Promise<void> {
  const { root, signal } = ctx;
  // No in-page "Back to agents": the app shell's header Back covers it (Wren M2).
  const title = h("h1", { tabindex: "-1" }, "…");
  const body = h("div", { class: "con-body" }, statusCard({ variant: "checking", title: COPY.checking }));
  root.replaceChildren(h("header", { class: "con-head con-head-chat" }, title), body);
  root.classList.add("con-page-chat");
  title.focus();

  const r = await loadAgents(signal);
  if (signal.aborted) return;
  if (!r.ok) {
    title.textContent = COPY.title;
    body.replaceChildren(failureCard(r.failure, ctx.rerender, ctx.signIn));
    return;
  }
  const agent = r.data.agents.find((a) => a.id === agentId);
  if (!agent) {
    title.textContent = COPY.title;
    body.replaceChildren(statusCard({ variant: "info", title: COPY.empty, actions: [h("a", { href: "/console", class: "con-btn con-btn-secondary" }, COPY.backToAgents)] }));
    return;
  }
  title.textContent = agent.firstName;
  document.title = `${agent.firstName} · Agents · Pocket Bartender`;
  mountChat(ctx, body, agent);
}

function mountChat(ctx: PageCtx, body: HTMLElement, agent: AgentCard): void {
  const { signal } = ctx;
  const s = session(agent.id);
  const name = agent.firstName;

  const log = h("ol", { class: "con-log", "aria-label": `Conversation with ${name}` });
  const live = h("p", { class: "visually-hidden", "aria-live": "polite" });
  const banner = h("p", { class: "con-banner", role: "status", hidden: true });
  const textarea = h("textarea", { class: "con-textarea", id: "con-msg", rows: "1", "aria-label": COPY.chat.input(name), placeholder: COPY.chat.input(name) });
  const counter = h("p", { class: "con-counter", id: "con-counter", hidden: true });
  const reason = h("p", { class: "con-reason", id: "con-reason", hidden: true });
  const sendBtn = h("button", { type: "button", class: "con-send", "aria-label": COPY.chat.send, "aria-describedby": "con-reason" }, ic("send"));
  const composer = h("form", { class: "con-composer", "aria-label": COPY.chat.input(name) },
    h("label", { for: "con-msg", class: "visually-hidden" }, COPY.chat.input(name)), textarea, sendBtn, counter, reason);
  body.replaceChildren(log, live, banner, composer);
  trackHeight(composer, "--composer-height", signal); // page padding + scroll-padding follow the real height (Wren M1)
  textarea.value = s.draft;

  let controller: AbortController | null = null;
  let streaming = false;
  let budgetUsed = false;
  let autoContinues = 0;
  let announceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingAnnounce = "";

  // ---------- rendering ----------
  const nodes = new Map<Item, HTMLElement>();
  function itemNode(it: Item): HTMLElement {
    switch (it.kind) {
      case "user":
        return h("li", { class: "con-msg con-msg-user" }, h("span", { class: "visually-hidden" }, `${COPY.chat.you}: `), h("p", { class: "con-text" }, visible(it.text)));
      case "agent": {
        const li = h("li", { class: "con-msg con-msg-agent" }, h("span", { class: "con-caps" }, name), h("p", { class: "con-text" }, visible(it.text)));
        if (it.note === "declined") li.append(h("p", { class: "con-note" }, ic("info"), COPY.chat.declined));
        if (it.note === "stopped") li.append(h("p", { class: "con-note" }, COPY.chat.stopped));
        if (it.note === "continuing") li.append(h("p", { class: "con-note" }, COPY.chat.continuing));
        if (it.note === "failed") {
          li.classList.add("con-msg-error");
          li.append(h("p", { class: "con-note", role: "alert" }, ic("alert"), COPY.chat.failed(name)), button(COPY.tryAgain, "secondary", () => void run()));
        }
        if (it.note === "cutoff") {
          li.classList.add("con-msg-error");
          li.append(h("p", { class: "con-note", role: "alert" }, ic("alert"), COPY.chat.cutOff), button(COPY.tryAgain, "secondary", () => void run()));
        }
        return li;
      }
      case "tool":
        return h("li", { class: `con-tool con-tool-${it.status}` },
          it.status === "running" ? h("span", { class: "con-spinner con-spinner-s", "aria-hidden": "true" }) : ic(it.status === "done" ? "check" : "alert"),
          h("span", {}, `${visible(it.label)}${it.status === "running" ? "…" : it.status === "error" ? " (failed)" : ""}`));
      case "proposal":
        return proposalCard(it.id, signal);
    }
  }
  function add(it: Item): HTMLElement {
    s.items.push(it);
    const n = itemNode(it);
    nodes.set(it, n);
    log.append(n);
    n.scrollIntoView({ block: "nearest" });
    return n;
  }
  function refresh(it: Item): void {
    const old = nodes.get(it);
    const n = itemNode(it);
    nodes.set(it, n);
    if (old) old.replaceWith(n);
    else log.append(n);
  }
  for (const it of s.items) {
    const n = itemNode(it);
    nodes.set(it, n);
    log.append(n);
  }
  if (s.items.length === 0) {
    const starters = h("li", { class: "con-empty" }, h("p", {}, COPY.chat.empty(name)),
      h("div", { class: "con-actions" }, ...COPY.chat.starters.map((t) => button(t, "secondary", () => { textarea.value = t; void send(); }))));
    log.append(starters);
  }

  function announce(text: string, now = false): void {
    pendingAnnounce += text;
    const flush = () => {
      announceTimer = null;
      if (pendingAnnounce.trim()) live.textContent = pendingAnnounce;
      pendingAnnounce = "";
    };
    if (now) {
      if (announceTimer) clearTimeout(announceTimer);
      flush();
    } else if (!announceTimer) announceTimer = setTimeout(flush, ANNOUNCE_MS);
  }

  function setBanner(text: string | null): void {
    banner.hidden = text === null;
    banner.textContent = text ?? "";
  }

  function updateComposer(): void {
    const bytes = utf8Bytes(textarea.value);
    const over = bytes > MAX_CHAT_MESSAGE_BYTES;
    counter.hidden = bytes < COUNTER_FROM;
    counter.textContent = over ? `${COPY.chat.tooLong}` : `${Math.round(bytes / 1024)} KB of ${MAX_CHAT_MESSAGE_BYTES / 1024} KB`;
    counter.classList.toggle("con-counter-over", over);
    const offline = navigator.onLine === false;
    textarea.disabled = budgetUsed || offline;
    let why = "";
    if (budgetUsed) why = COPY.chat.budget;
    else if (offline) why = COPY.chat.offline;
    else if (over) why = COPY.chat.tooLong;
    reason.hidden = why === "";
    reason.textContent = why;
    sendBtn.replaceChildren(ic(streaming ? "stop" : "send"));
    sendBtn.setAttribute("aria-label", streaming ? COPY.chat.stop : COPY.chat.send);
    sendBtn.classList.toggle("con-send-stop", streaming);
    sendBtn.disabled = !streaming && (budgetUsed || offline || over || textarea.value.trim() === "");
  }

  // ---------- sending ----------
  async function send(): Promise<void> {
    const text = textarea.value.trim();
    if (!text || streaming || budgetUsed) return;
    if (utf8Bytes(text) > MAX_CHAT_MESSAGE_BYTES) {
      updateComposer();
      return;
    }
    log.querySelector(".con-empty")?.remove();
    // An unanswered user turn (stopped or failed before any reply) is replaced, so roles keep alternating.
    if (s.history.at(-1)?.role === "user") s.history.pop();
    s.history.push({ role: "user", content: text });
    add({ kind: "user", text });
    textarea.value = "";
    s.draft = "";
    autoContinues = 0;
    await run();
  }

  async function run(isRetryAfterSignIn = false): Promise<void> {
    const trimmed = trimHistory(s.history);
    if (!trimmed) {
      setBanner(COPY.chat.tooLong);
      return;
    }
    controller = new AbortController();
    const onPageAbort = () => controller?.abort();
    signal.addEventListener("abort", onPageAbort, { once: true });
    streaming = true;
    setBanner(COPY.chat.thinking);
    updateComposer();
    let agentItem: Extract<Item, { kind: "agent" }> | null = null;
    let textNode: HTMLElement | null = null;
    let terminal: ChatEvent | null = null;
    let failure: Failure | null = null;

    const appendText = (t: string) => {
      if (!agentItem) {
        agentItem = { kind: "agent", text: "" };
        const li = add(agentItem);
        li.setAttribute("aria-busy", "true");
        li.classList.add("con-msg-streaming");
        textNode = li.querySelector(".con-text");
        setBanner(COPY.chat.streaming(name));
      }
      agentItem.text += t;
      if (textNode) textNode.textContent = visible(agentItem.text);
      announce(t);
    };

    try {
      const res = await postConsole("/api/console/chat", { agent: agent.id, messages: trimmed }, controller.signal);
      if (!res.ok || !res.body) {
        failure = res.ok ? { kind: "network" } : await failureOf(res);
      } else {
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += value;
          let cut: number;
          while ((cut = buf.indexOf("\n\n")) !== -1) {
            const ev = parseSseFrame(buf.slice(0, cut));
            buf = buf.slice(cut + 2);
            if (!ev) continue;
            if (ev.type === "text") appendText(ev.text);
            else if (ev.type === "tool") {
              const running = [...s.items].reverse().find((i): i is Extract<Item, { kind: "tool" }> => i.kind === "tool" && i.status === "running" && i.name === ev.name && i.label === ev.label);
              if (running && ev.status !== "running") {
                running.status = ev.status;
                refresh(running);
              } else add({ kind: "tool", name: ev.name, status: ev.status, label: ev.label });
              agentItem = null; // text after a tool starts a new bubble
              textNode = null;
            } else if (ev.type === "proposal") {
              add({ kind: "proposal", id: ev.proposalId });
              announce(`${COPY.chat.proposalCreated}. `, true);
            } else if (ev.type === "continue" || ev.type === "done" || ev.type === "error") terminal = ev;
          }
        }
      }
    } catch (e) {
      failure = failureFromThrow(e);
    } finally {
      signal.removeEventListener("abort", onPageAbort);
    }
    streaming = false;
    controller = null;
    announce("", true);
    for (const li of log.querySelectorAll(".con-msg-streaming")) {
      li.removeAttribute("aria-busy");
      li.classList.remove("con-msg-streaming");
    }
    if (signal.aborted) return;

    // Everything the agent said this turn becomes one assistant message in the history.
    const said = s.items.slice(lastUserIndex(s.items) + 1)
      .filter((i): i is Extract<Item, { kind: "agent" }> => i.kind === "agent" && i.text.trim() !== "").map((i) => i.text).join("\n\n").trim();
    const last = [...s.items].reverse().find((i): i is Extract<Item, { kind: "agent" }> => i.kind === "agent");
    const lastIsThisTurn = last !== undefined && s.items.indexOf(last) > lastUserIndex(s.items);
    const remember = (fallback?: string) => {
      const content = said || fallback;
      if (content) s.history.push({ role: "assistant", content });
    };
    const markLast = (note: NonNullable<Extract<Item, { kind: "agent" }>["note"]>) => {
      if (last && lastIsThisTurn) {
        last.note = note;
        refresh(last);
      } else {
        const it: Item = { kind: "agent", text: "", note };
        add(it);
      }
    };

    const t = terminal as ChatEvent | null;
    if (failure) {
      if (failure.kind === "aborted") {
        setBanner(null);
        remember();
        markLast("stopped");
      } else if (failure.kind === "budget") {
        budgetUsed = true;
        setBanner(COPY.chat.budget);
      } else if ((failure.kind === "signed_out" || failure.kind === "reauth") && !isRetryAfterSignIn) {
        setBanner(null);
        if (await requestSignIn("expired", () => textarea)) return run(true);
      } else if (failure.kind === "forbidden" || failure.kind === "disabled" || failure.kind === "not_configured") {
        body.replaceChildren(failureCard(failure, ctx.rerender, ctx.signIn));
        return;
      } else if (failure.kind === "rate_limited") {
        setBanner(COPY.rateLimited);
      } else if (failure.kind === "api" && failure.code === "history_too_long") {
        setBanner(COPY.chat.tooLong);
      } else if (failure.kind === "offline") {
        setBanner(COPY.chat.offline);
      } else {
        setBanner(null);
        // Wren L1: the note carries the message; the text stays empty so it never enters the history.
        const it: Item = { kind: "agent", text: "", note: "failed" };
        add(it);
      }
    } else if (t?.type === "done") {
      setBanner(null);
      remember();
    } else if (t?.type === "continue") {
      remember("(working on it)");
      if (autoContinues < 1) {
        autoContinues++;
        markLast("continuing");
        setBanner(COPY.chat.continuing);
        s.history.push({ role: "user", content: "Continue." });
        return run();
      }
      setBanner(null);
      const cont = button(COPY.chat.continue, "secondary", () => {
        cont.remove();
        autoContinues = 0;
        s.history.push({ role: "user", content: "Continue." });
        void run();
      });
      log.append(h("li", { class: "con-continue" }, cont));
    } else if (t?.type === "error") {
      setBanner(null);
      if (t.error.code === "refusal") {
        remember();
        markLast("declined");
      } else if (t.error.code === "budget_exceeded" || t.error.code === "budget_not_configured") {
        remember();
        budgetUsed = true;
        setBanner(COPY.chat.budget);
      } else {
        markLast("cutoff");
      }
    } else {
      setBanner(null);
      markLast("cutoff");
    }
    updateComposer();
    if (document.activeElement === document.body || document.activeElement === sendBtn) textarea.focus();
  }

  // ---------- events ----------
  textarea.addEventListener("input", () => {
    s.draft = textarea.value;
    updateComposer();
  }, { signal });
  textarea.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void send();
    } else if (e.key === "Escape" && streaming) {
      e.preventDefault();
      controller?.abort();
    }
  }, { signal });
  composer.addEventListener("submit", (e) => {
    e.preventDefault();
    void send();
  }, { signal });
  sendBtn.addEventListener("click", () => {
    if (streaming) controller?.abort();
    else void send();
  }, { signal });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && streaming) controller?.abort();
  }, { signal });
  window.addEventListener("online", updateComposer, { signal });
  window.addEventListener("offline", updateComposer, { signal });
  signal.addEventListener("abort", () => {
    if (announceTimer) clearTimeout(announceTimer);
  });
  updateComposer();
}

// ---------- proposal card in the chat ----------
function proposalCard(id: string, signal: AbortSignal): HTMLElement {
  const summary = h("p", { class: "con-proposal-summary" }, COPY.chat.proposalCreated);
  const meta = h("p", { class: "con-small con-muted" });
  const chip = h("span", {});
  const li = h("li", { class: "con-proposal-card" },
    h("p", { class: "con-caps" }, ic("file"), COPY.chat.proposal), summary, meta, chip,
    h("a", { href: `/console/proposals/${id}`, class: "con-btn con-btn-secondary con-btn-block" }, COPY.proposal.review));
  void getJson(`/api/console/proposals/${id}`, ProposalResponse, signal).then((r) => {
    if (!r.ok) return;
    const p = r.data.proposal;
    summary.textContent = visible(p.summary);
    let added = 0;
    let removed = 0;
    for (const f of p.files) {
      const c = countChanges(diffLines(f.baseContent, f.content));
      added += c.added;
      removed += c.removed;
    }
    meta.textContent = `${p.files.length} file${p.files.length === 1 ? "" : "s"}, ${COPY.proposal.counts(added, removed)}`;
    chip.replaceWith(statusChip(p.status));
  });
  return li;
}
