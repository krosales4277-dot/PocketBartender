// /console/proposals/:id: summary, files, checks, diff, and Approve / Reject (app-flows §10.4–10.5,
// visual-spec 4.18–4.19). Diffs are rendered as text with +/− markers (never HTML, never colour alone).
import { h } from "../../lib/dom";
import { DecisionResponse, ProposalResponse, type ProposalFile } from "../../shared/contracts/console";
import { getJson, postJson, type Failure } from "./api";
import type { PageCtx } from "./agents-page";
import { setChatDraft } from "./chat-page";
import { COPY } from "./copy";
import { countChanges, diffLines, toHunks, visible, type DiffRow } from "./diff";
import { button, failureCard, ic, navigate, requestSignIn, statusCard, statusChip, trackHeight } from "./ui";

type Proposal = ProposalResponse["proposal"];
const COLLAPSE_AFTER = 200;

let uid = 0;
const nextId = (p: string) => `${p}-${++uid}`;

export async function renderProposal(ctx: PageCtx, id: string): Promise<void> {
  const { root, signal } = ctx;
  // No in-page "Back to agents": the app shell's header Back covers it (Wren M2).
  const title = h("h1", { tabindex: "-1" }, COPY.proposal.title);
  const body = h("div", { class: "con-body" }, statusCard({ variant: "checking", title: COPY.checking }));
  root.replaceChildren(h("header", { class: "con-head" }, title), body);
  root.classList.add("con-page-proposal");
  title.focus();

  const r = await getJson(`/api/console/proposals/${encodeURIComponent(id)}`, ProposalResponse, signal);
  if (signal.aborted) return;
  if (!r.ok) {
    if (r.failure.kind === "api" && r.failure.status === 404) {
      body.replaceChildren(statusCard({ variant: "info", title: COPY.proposal.notFound, actions: [h("a", { href: "/console", class: "con-btn con-btn-secondary" }, COPY.backToAgents)] }));
    } else body.replaceChildren(failureCard(r.failure, ctx.rerender, ctx.signIn));
    return;
  }
  showProposal(ctx, body, r.data.proposal, title);
}

function rowsFor(f: ProposalFile): DiffRow[] {
  return diffLines(f.baseContent, f.content);
}

function showProposal(ctx: PageCtx, body: HTMLElement, p: Proposal, heading: HTMLElement): void {
  const { signal } = ctx;
  const diffs = p.files.map((f) => ({ f, rows: rowsFor(f), id: nextId("con-diff") }));
  const decidable = p.status === "pending" || p.status === "error";
  const blockers = p.flags;

  // 1. Summary
  const chipHolder = h("div", { class: "con-prop-status" }, statusChip(p.status));
  const created = new Date(p.createdAt);
  const summary = h("section", { class: "con-prop-summary" },
    chipHolder,
    h("p", { class: "con-small con-muted" }, COPY.proposal.by(p.agent, Number.isNaN(created.getTime()) ? p.createdAt : created.toLocaleString())),
    h("p", { class: "con-prop-text" }, visible(p.summary)));

  // 2. Files
  const fileList = h("ul", { class: "con-files" }, ...diffs.map(({ f, rows, id }) => {
    const { added, removed } = countChanges(rows);
    const jump = h("button", { type: "button", class: "con-file-row" },
      h("span", { class: "con-file-action" }, ic(f.action === "create" ? "plus" : f.action === "update" ? "edit" : "trash"), COPY.proposal.action[f.action]),
      h("code", { class: "con-file-path" }, visible(f.path)),
      h("span", { class: "con-file-counts" }, h("span", { "aria-hidden": "true" }, `+${added} -${removed}`), h("span", { class: "visually-hidden" }, COPY.proposal.counts(added, removed))));
    jump.addEventListener("click", () => document.getElementById(id)?.focus(), { signal });
    return h("li", {}, jump);
  }));

  // 3. Checks
  const checks = h("ul", { class: "con-checks" });
  if (blockers.length === 0) {
    for (const line of COPY.proposal.checksOk) checks.append(h("li", { class: "con-check" }, ic("check"), line));
  } else {
    for (const f of blockers) checks.append(h("li", { class: "con-check con-check-blocked", role: "alert" }, ic("alert"), COPY.proposal.blocked(visible(f))));
  }

  // 4. Diffs
  const diffSections = diffs.map(({ f, rows, id }) => diffView(f, rows, id));

  // 5. Action bar / outcome
  const outcome = h("div", { class: "con-outcome" });
  const bar = actionBar(ctx, p, decidable, blockers, outcome, chipHolder, heading);

  body.replaceChildren(summary, h("h2", { class: "con-section-title" }, "Files"), fileList,
    h("h2", { class: "con-section-title" }, "Checks"), checks, ...diffSections, outcome, ...(bar ? [bar] : []));
  if (bar) trackHeight(bar, "--actionbar-height", signal); // padding + scroll-padding follow the real height (Wren M1)
  if (!decidable) outcome.append(decidedCard(p));
}

function diffView(f: ProposalFile, rows: DiffRow[], id: string): HTMLElement {
  const word = f.action === "create" ? "created" : f.action === "update" ? "changed" : "removed";
  const head = h("h3", { class: "con-diff-head" }, h("code", {}, visible(f.path)), ` ${word}`);
  const hunks = toHunks(rows);
  const region = h("div", { class: "con-diff", id, tabindex: "0", role: "region", "aria-label": COPY.proposal.diffLabel(f.path) });
  if (hunks.length === 0) {
    region.append(h("p", { class: "con-muted" }, COPY.proposal.noChanges));
    return h("section", { class: "con-diff-file" }, head, region);
  }
  const all: (DiffRow | { kind: "hunk"; header: string })[] = [];
  for (const hk of hunks) all.push({ kind: "hunk", header: hk.header }, ...hk.rows);
  const table = h("div", { class: "con-diff-rows" });
  const renderRows = (limit: number) => {
    table.replaceChildren(...all.slice(0, limit).map((r) => {
      if (r.kind === "hunk") return h("div", { class: "con-row con-row-hunk" }, h("span", { class: "con-gutter" }), h("span", { class: "con-marker" }), h("span", { class: "con-code" }, r.header));
      const no = r.kind === "add" ? r.newNo : r.oldNo;
      const marker = r.kind === "add" ? "+" : r.kind === "del" ? "-" : " ";
      const hidden = r.kind === "add" ? COPY.proposal.addedLine : r.kind === "del" ? COPY.proposal.removedLine : "";
      return h("div", { class: `con-row con-row-${r.kind}` },
        h("span", { class: "con-gutter", "aria-hidden": "true" }, String(no)),
        h("span", { class: "con-marker" }, marker),
        h("span", { class: "con-code" }, hidden ? h("span", { class: "visually-hidden" }, `${hidden}: `) : null, visible(r.text)));
    }));
  };
  renderRows(COLLAPSE_AFTER);
  region.append(table);
  const section = h("section", { class: "con-diff-file" }, head, region);
  if (all.length > COLLAPSE_AFTER) {
    const more = button(COPY.proposal.showAll(all.length), "secondary", () => {
      renderRows(all.length);
      more.remove();
      region.focus();
    });
    section.append(more);
  }
  return section;
}

function decidedCard(p: Proposal): HTMLElement {
  if (p.status === "committed" && p.commitSha && p.commitUrl) return committedCard(p.commitSha, p.commitUrl, COPY.approve.committed);
  if (p.status === "rejected") return statusCard({ variant: "info", title: COPY.approve.rejected });
  if (p.status === "conflict") return statusCard({ variant: "error", title: COPY.approve.conflict });
  if (p.status === "approving") return statusCard({ variant: "checking", title: COPY.approve.inProgress, actions: [button(COPY.approve.checkStatus, "secondary", () => navigate(location.pathname))] });
  return statusCard({ variant: "info", title: COPY.proposal.status[p.status] });
}

function committedCard(sha: string, url: string, title: string): HTMLElement {
  const link = h("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, COPY.approve.commit(sha.slice(0, 7)));
  const card = statusCard({ variant: "info", title, body: COPY.approve.rebuilding });
  card.querySelector(".con-status-text")?.append(h("p", {}, link));
  return card;
}

/** Native <dialog> confirm sheet; resolves true on confirm. Focus returns to `opener`. */
function confirmSheet(opener: HTMLElement, title: string, bodyText: string, confirmLabel: string, danger: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const titleId = nextId("con-sheet-title");
    const dialog = h("dialog", { class: "sheet con-sheet", "aria-labelledby": titleId });
    const cancel = button(COPY.proposal.cancel, "secondary", () => dialog.close("cancel"));
    const ok = button(confirmLabel, danger ? "danger" : "primary", () => {
      ok.disabled = true; // one request per activation (AC-APR-5)
      dialog.close("ok");
    });
    dialog.append(h("h2", { id: titleId, class: "con-card-title" }, title), h("p", {}, bodyText), h("div", { class: "con-actions" }, cancel, ok));
    dialog.addEventListener("close", () => {
      const result = dialog.returnValue === "ok";
      dialog.remove();
      opener.focus();
      resolve(result);
    }, { once: true });
    document.body.append(dialog);
    dialog.showModal();
    cancel.focus();
  });
}

/** aria-disabled (not `disabled`) keeps the button focusable and its reason readable (Wren L2). */
function setOff(b: HTMLButtonElement, off: boolean): void {
  if (off) b.setAttribute("aria-disabled", "true");
  else b.removeAttribute("aria-disabled");
}
const isOff = (b: HTMLButtonElement) => b.getAttribute("aria-disabled") === "true";

function actionBar(ctx: PageCtx, p: Proposal, decidable: boolean, blockers: readonly string[], outcome: HTMLElement, chipHolder: HTMLElement, heading: HTMLElement): HTMLElement | null {
  if (!decidable) return null;
  const { signal } = ctx;
  const reasonId = nextId("con-bar-reason");
  const reason = h("p", { class: "con-bar-reason", id: reasonId, hidden: true });
  const approve = button(COPY.proposal.approve, "primary", () => void onApprove(), { "aria-describedby": reasonId });
  const reject = button(COPY.proposal.reject, "secondary", () => void onReject());
  const bar = h("div", { class: "con-actionbar", role: "group", "aria-label": "Decision" }, reason, h("div", { class: "con-actions" }, approve, reject));
  /** A request is in flight: both buttons ignore activation. */
  let busy = false;
  /** The server said CONSOLE_APPROVE_ENABLED is off: review and Reject still work. */
  let approveSwitchedOff = false;
  // The sign-in sheet hands focus back to the proposal heading, never to a busy button (Wren L2).
  const returnFocus = () => (heading.isConnected ? heading : null);

  const update = () => {
    const offline = navigator.onLine === false;
    const why = blockers.length
      ? COPY.proposal.blocked(visible(blockers[0] ?? ""))
      : approveSwitchedOff ? COPY.approve.disabled : offline ? COPY.proposal.offline : "";
    setOff(approve, busy || why !== "");
    setOff(reject, busy || offline);
    reason.hidden = why === "";
    reason.replaceChildren(...(why ? [ic(approveSwitchedOff && !blockers.length ? "info" : "alert"), why] : []));
  };
  window.addEventListener("online", update, { signal });
  window.addEventListener("offline", update, { signal });
  update();

  const show = (card: HTMLElement, status?: Proposal["status"]) => {
    if (status) chipHolder.replaceChildren(statusChip(status));
    outcome.replaceChildren(card);
    card.querySelector<HTMLElement>(".con-card-title")?.focus();
  };

  async function onApprove(): Promise<void> {
    if (isOff(approve)) return;
    if (!(await confirmSheet(approve, COPY.approve.title, COPY.approve.body(p.files.length), COPY.approve.confirm, false))) return;
    busy = true;
    update();
    approve.setAttribute("aria-busy", "true");
    approve.textContent = COPY.approve.working;
    chipHolder.replaceChildren(statusChip("approving"));
    const result = await approveOnce(false);
    busy = false;
    approve.removeAttribute("aria-busy");
    approve.textContent = COPY.proposal.approve;
    if (result === "done") bar.remove();
    else {
      chipHolder.replaceChildren(statusChip(p.status));
      update();
    }
  }

  async function approveOnce(retried: boolean): Promise<"done" | "again"> {
    const r = await postJson(`/api/console/proposals/${encodeURIComponent(p.id)}/approve`, {}, DecisionResponse);
    if (r.ok) {
      const d = r.data.proposal;
      if (d.status === "committed" && d.commitSha && d.commitUrl) {
        show(committedCard(d.commitSha, d.commitUrl, COPY.approve.committed), "committed");
        return "done";
      }
      show(statusCard({ variant: "error", title: COPY.approve.failed, alert: true }));
      return "again";
    }
    const f: Failure = r.failure;
    if ((f.kind === "reauth" || f.kind === "signed_out") && !retried) {
      // "Confirm it's you": a fresh sign-in, then Approve runs again automatically, once.
      const ok = await requestSignIn(f.kind === "reauth" ? "reauth" : "expired", returnFocus);
      if (ok) return approveOnce(true);
      show(statusCard({ variant: "info", title: COPY.approve.cancelled }));
      return "again";
    }
    if (f.kind === "api" && f.code === "conflict") {
      const ask = button(COPY.approve.askAgent, "primary", () => {
        setChatDraft(p.agent, `Main changed under your proposal ${p.id} ("${p.summary.slice(0, 120)}"). Please read the current files and propose the change again.`);
        navigate(`/console/agents/${p.agent}`);
      });
      const backLink = h("a", { href: "/console", class: "con-btn con-btn-secondary" }, COPY.approve.backToProposals);
      show(statusCard({ variant: "error", title: COPY.approve.conflict, actions: [ask, backLink], alert: true }), "conflict");
      return "done";
    }
    if (f.kind === "api" && (f.code === "path_denied" || f.code === "content_flagged")) {
      const list = h("ul", {}, ...f.flags.map((x) => h("li", {}, visible(x))));
      const card = statusCard({ variant: "error", title: COPY.approve.blocked, alert: true });
      card.querySelector(".con-status-text")?.append(list);
      show(card, "error");
      return "done";
    }
    if (f.kind === "api" && f.code === "approve_in_progress") {
      show(statusCard({ variant: "checking", title: COPY.approve.inProgress, actions: [button(COPY.approve.checkStatus, "secondary", () => ctx.rerender())] }), "approving");
      return "done";
    }
    if (f.kind === "api" && f.code === "already_decided") {
      ctx.rerender();
      return "done";
    }
    if (f.kind === "offline") {
      show(statusCard({ variant: "offline", title: COPY.approve.offline }));
      return "again";
    }
    if (f.kind === "rate_limited") {
      show(statusCard({ variant: "clock", title: COPY.rateLimited }));
      return "again";
    }
    if (f.kind === "approve_disabled") {
      // Second server switch is off (Vera C-1b): nothing was read or changed; Reject still works.
      approveSwitchedOff = true;
      show(statusCard({ variant: "cog", title: COPY.approve.disabled }));
      return "again";
    }
    if (f.kind === "forbidden" || f.kind === "disabled" || f.kind === "not_configured") {
      show(failureCard(f, ctx.rerender, ctx.signIn));
      return "done";
    }
    const tryAgain = button(COPY.tryAgain, "primary", () => void onApproveDirect());
    const check = button(COPY.approve.checkStatus, "secondary", () => ctx.rerender());
    show(statusCard({ variant: "error", title: COPY.approve.failed, actions: [tryAgain, check], alert: true }), "error");
    return "again";
  }

  async function onApproveDirect(): Promise<void> {
    if (isOff(approve)) return;
    busy = true;
    update();
    const result = await approveOnce(false);
    busy = false;
    if (result === "done") bar.remove();
    else update();
  }

  async function onReject(): Promise<void> {
    if (isOff(reject)) return;
    if (!(await confirmSheet(reject, COPY.proposal.rejectTitle, COPY.proposal.rejectBody, COPY.proposal.reject, true))) return;
    busy = true;
    update();
    const r = await postJson(`/api/console/proposals/${encodeURIComponent(p.id)}/reject`, {}, DecisionResponse);
    busy = false;
    if (r.ok) {
      bar.remove();
      show(statusCard({ variant: "info", title: COPY.approve.rejected }), "rejected");
      return;
    }
    if (r.failure.kind === "api" && r.failure.code === "already_decided") {
      ctx.rerender();
      return;
    }
    if (r.failure.kind === "signed_out" && (await requestSignIn("expired", returnFocus))) {
      update();
      return onReject();
    }
    show(statusCard({ variant: "error", title: COPY.checkFailed, alert: true }));
    update();
  }

  return bar;
}
