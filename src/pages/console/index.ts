// The Agent Console module (ADR 0002 §6). main.ts loads it lazily on /console* and calls mountConsole(el):
//   /console                  Agents list
//   /console/agents/:id       chat with one agent
//   /console/proposals/:id    one proposal, its diff, Approve / Reject
// Gate order (app-flows §10.1): configured? → signed in? → the server decides the role on every call.
// Hidden UI is not a control: every /api/console/* call is checked server-side (super_admin, D7).
import "./console.css";
import { h } from "../../lib/dom";
import type { Mount, Unmount } from "../../shared/contracts/mount";
import { renderAgents, type PageCtx } from "./agents-page";
import { renderChat } from "./chat-page";
import { COPY } from "./copy";
import { renderProposal } from "./proposal-page";
import { button, clientGate, requestSignIn, statusCard } from "./ui";

export { OPEN_SIGN_IN_EVENT, type OpenSignInDetail } from "../../shared/contracts/mount";

type ConsoleRoute = { kind: "list" } | { kind: "chat"; id: string } | { kind: "proposal"; id: string } | { kind: "unknown" };

export function consoleRoute(pathname: string): ConsoleRoute {
  const p = pathname.replace(/\/+$/, "") || "/";
  if (p === "/console") return { kind: "list" };
  let m = /^\/console\/agents\/([a-z0-9][a-z0-9-]{0,63})$/.exec(p);
  if (m?.[1]) return { kind: "chat", id: m[1] };
  m = /^\/console\/proposals\/([A-Za-z0-9_-]{1,64})$/.exec(p);
  if (m?.[1]) return { kind: "proposal", id: m[1] };
  return { kind: "unknown" };
}

export const mountConsole: Mount = (el: HTMLElement): Unmount => {
  const root = h("div", { class: "con-page" });
  el.replaceChildren(root);
  let controller = new AbortController();

  const signIn = () => {
    void requestSignIn("agents", () => root.querySelector<HTMLElement>("button")).then((ok) => {
      if (ok) rerender();
    });
  };

  const render = async (signal: AbortSignal) => {
    const ctx: PageCtx = { root, signal, rerender, signIn };
    root.className = "con-page";
    const gate = await clientGate();
    if (signal.aborted) return;
    if (gate !== "ok") {
      const title = h("h1", { tabindex: "-1" }, COPY.title);
      // Not configured: no network request to Supabase or /api/console/* (AC-AG-3).
      const card = gate === "not_configured"
        ? statusCard({ variant: "cog", title: COPY.notConfigured })
        : statusCard({ variant: "info", title: COPY.signedOut, actions: [button(COPY.signIn, "primary", signIn)] });
      root.replaceChildren(h("header", { class: "con-head" }, title), card);
      title.focus();
      return;
    }
    const route = consoleRoute(location.pathname);
    if (route.kind === "chat") return renderChat(ctx, route.id);
    if (route.kind === "proposal") return renderProposal(ctx, route.id);
    return renderAgents(ctx);
  };

  function rerender(): void {
    controller.abort();
    controller = new AbortController();
    void render(controller.signal);
  }

  void render(controller.signal);
  return () => {
    controller.abort(); // stops fetches and the chat stream, removes listeners registered with the signal
    for (const d of document.querySelectorAll("dialog.con-sheet")) d.remove();
  };
};
