// Proposal records and the Approve / Reject state machine (server only).
// Docs: docs/04-agent-console.md §6, ADR 0002 §3 (Approve idempotency table), threat model §6–7,
// skills approval-pipeline + github-rest-commits.
//
// Store: Blobs `proposals` (strong), key = proposal id (blobKeys.proposal). The record keeps the files to
// commit, their base blob SHAs and base content (for the diff), the status, flags and an audit trail.
// A stored `delete` OMITS content, so no empty body can ever be committed by mistake.
//
// States: pending → approving → committed | conflict | error;  pending | error | conflict → rejected.
// Every transition is an etag-conditional write (onlyIfMatch). Approve is idempotent:
//   committed → 200 same SHA · approving (< 90 s) → 409 approve_in_progress · rejected → 409 already_decided
//   conflict → 409 conflict · allow-list/content recheck fails → 422 path_denied / content_flagged.
// An `approving` record older than 90 s (a function that died mid-commit) may be taken over; the commit
// step is still idempotent because github.ts finds an existing commit carrying `Proposal: <id>`.
import { randomBytes, randomUUID } from "node:crypto";
import { getStore } from "@netlify/blobs";
import { z } from "zod";
import { BLOB_STORES, blobKeys } from "../../../src/shared/contracts/blobs";
import { CONTRACT_VERSION, SafeId } from "../../../src/shared/contracts/common";
import {
  AgentId,
  MAX_PROPOSAL_FILE_BYTES,
  MAX_PROPOSAL_FILES,
  MAX_PROPOSAL_SUMMARY_CHARS,
  ProposalDetail,
  ProposalStatus,
  type ProposalFile,
} from "../../../src/shared/contracts/console";
import type { ErrorCode } from "../../../src/shared/contracts/errors";
import { checkProposal, type ProposalError } from "./allowlist";
import { GitHubError, isCommitSha, type CommitInput, type CommitResult, type RepoFile } from "./github";

/** An `approving` record older than this may be taken over by a new Approve. */
export const APPROVE_TAKEOVER_MS = 90_000;
const MAX_AUDIT = 50;

// ---------- store ----------
export type ProposalStore = {
  getWithMetadata(key: string, opts: { type: "json"; consistency: "strong" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, data: unknown, opts: { onlyIfNew: true } | { onlyIfMatch: string }): Promise<{ modified: boolean; etag?: string }>;
  list(opts?: { prefix?: string }): Promise<{ blobs: { key: string; etag?: string }[] }>;
};

export function proposalsStore(): ProposalStore {
  return getStore({ name: BLOB_STORES.proposals, consistency: "strong" }) as unknown as ProposalStore;
}

// ---------- record ----------
const Sha40 = z.string().regex(/^[0-9a-f]{40}$/);

const StoredFile = z.object({
  path: z.string().min(1).max(200),
  action: z.enum(["create", "update", "delete"]),
  content: z.string().optional(),
  baseBlobSha: Sha40.optional(),
  baseContent: z.string().optional(),
}).strict();
export type StoredFile = z.infer<typeof StoredFile>;

const AuditEntry = z.object({
  at: z.string(),
  event: z.string().max(40),
  /** Supabase user id (UUID) of the person who acted; never an email. */
  by: z.string().max(64).optional(),
  detail: z.string().max(300).optional(),
}).strict();
export type AuditEntry = z.infer<typeof AuditEntry>;

export const StoredProposal = z.object({
  version: z.literal(CONTRACT_VERSION),
  id: SafeId,
  agent: AgentId,
  createdAt: z.string(),
  createdBy: z.string().max(64),
  status: ProposalStatus,
  baseCommit: Sha40,
  summary: z.string().min(1).max(MAX_PROPOSAL_SUMMARY_CHARS),
  files: z.array(StoredFile).min(1).max(MAX_PROPOSAL_FILES),
  /** Reasons shown next to the diff (approve-time check failures). */
  flags: z.array(z.string().min(1).max(200)).max(20),
  approving: z.object({ since: z.string(), attempt: z.string(), head: Sha40.optional() }).strict().nullable(),
  commitSha: Sha40.nullable(),
  commitUrl: z.string().regex(/^https:\/\/github\.com\//).nullable(),
  audit: z.array(AuditEntry).max(MAX_AUDIT),
}).strict();
export type StoredProposal = z.infer<typeof StoredProposal>;

export class ProposalStoreError extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "ProposalStoreError";
  }
}

export type Loaded = { record: StoredProposal; etag: string };

/** Load one record (strong). Null when absent. Throws ProposalStoreError on a corrupt record or read failure. */
export async function loadProposal(store: ProposalStore, id: string): Promise<Loaded | null> {
  if (!SafeId.safeParse(id).success) return null;
  let entry: { data: unknown; etag?: string } | null;
  try {
    entry = await store.getWithMetadata(blobKeys.proposal(id), { type: "json", consistency: "strong" });
  } catch {
    throw new ProposalStoreError("read failed");
  }
  if (!entry) return null;
  const parsed = StoredProposal.safeParse(entry.data);
  if (!parsed.success || parsed.data.id !== id || !entry.etag) throw new ProposalStoreError("corrupt record");
  return { record: parsed.data, etag: entry.etag };
}

async function writeIfMatch(store: ProposalStore, record: StoredProposal, etag: string): Promise<string | null> {
  try {
    const r = await store.setJSON(blobKeys.proposal(record.id), record, { onlyIfMatch: etag });
    return r.modified ? (r.etag ?? "") : null;
  } catch {
    throw new ProposalStoreError("write failed");
  }
}

function audit(record: StoredProposal, entry: AuditEntry): AuditEntry[] {
  return [...record.audit, entry].slice(-MAX_AUDIT);
}

export function newProposalId(now: Date): string {
  return `p-${now.toISOString().slice(0, 10).replace(/-/g, "")}-${randomBytes(6).toString("hex")}`;
}

// ---------- views for the browser ----------
export function toSummary(r: StoredProposal) {
  return { id: r.id, agent: r.agent, summary: r.summary, status: r.status, createdAt: r.createdAt, paths: r.files.map((f) => f.path) };
}

export function toDetail(r: StoredProposal): z.infer<typeof ProposalDetail> {
  const files: ProposalFile[] = r.files.map((f) => ({
    path: f.path,
    action: f.action,
    content: f.action === "delete" ? null : (f.content ?? ""),
    baseContent: f.action === "create" ? null : (f.baseContent ?? ""),
  }));
  return { ...toSummary(r), files, flags: r.flags, commitSha: r.commitSha, commitUrl: r.commitUrl };
}

/** The exact object the allow-list checks (and later commits): path, action, content only. */
export function checkableFiles(files: readonly StoredFile[]): { path: string; action: string; content?: string }[] {
  return files.map((f) => (f.content === undefined ? { path: f.path, action: f.action } : { path: f.path, action: f.action, content: f.content }));
}

/** Plain reasons for the UI and the agent, e.g. "src/x.ts: reads environment variables". */
export function reasonsOf(errors: readonly ProposalError[]): string[] {
  return errors.slice(0, 20).map((e) => `${e.path ? `${e.path}: ` : ""}${e.reason}`.slice(0, 200));
}

// ---------- propose (from the chat's propose_change tool) ----------
export const ProposeInput = z.object({
  summary: z.string().trim().min(1).max(MAX_PROPOSAL_SUMMARY_CHARS),
  files: z.array(z.object({
    path: z.string(),
    action: z.enum(["create", "update", "delete"]),
    content: z.string().optional(),
  }).strict()).min(1).max(MAX_PROPOSAL_FILES),
}).strict();

export type ProposeDeps = {
  store: ProposalStore;
  /** Verified Supabase `sub` of the caller. */
  sub: string;
  agent: string;
  /** Head of main right now; the base for every file. */
  head: string;
  readBase: (path: string) => Promise<RepoFile>;
  /** Count against the per-user daily proposal limit; throw to refuse. Called only for valid proposals. */
  countProposal: () => Promise<void>;
  now?: () => Date;
};

export type ProposeResult = { ok: true; id: string; record: StoredProposal } | { ok: false; reasons: string[] };

/**
 * Validate a propose_change input, run the allow-list and content checks, read each file's base from
 * main (base blob SHA + base content), and store a `pending` record (onlyIfNew). Never writes to GitHub.
 */
export async function proposeChange(input: unknown, d: ProposeDeps): Promise<ProposeResult> {
  const parsed = ProposeInput.safeParse(input);
  if (!parsed.success) {
    return { ok: false, reasons: ["The proposal must have a summary (≤ 500 characters) and 1–10 files, each with path, action and, for create and update, the whole content."] };
  }
  const now = (d.now ?? (() => new Date()))();
  const files: StoredFile[] = [];
  for (const f of parsed.data.files) {
    if (f.action === "delete") {
      if (f.content !== undefined && f.content !== "") return { ok: false, reasons: [`${f.path.slice(0, 200)}: delete must not carry content`] };
      files.push({ path: f.path, action: "delete" });
    } else {
      files.push({ path: f.path, action: f.action, ...(f.content === undefined ? {} : { content: f.content }) });
    }
  }
  const check = checkProposal({ summary: parsed.data.summary, files: checkableFiles(files) });
  if (!check.ok) return { ok: false, reasons: reasonsOf(check.errors) };
  if (!isCommitSha(d.head)) return { ok: false, reasons: ["Couldn't read the current state of main. Try again."] };

  await d.countProposal();

  for (const f of files) {
    const base = await d.readBase(f.path);
    if (f.action === "create") {
      if (base.kind !== "missing") return { ok: false, reasons: [`${f.path}: already exists on main; use update`] };
      continue;
    }
    if (base.kind === "missing") return { ok: false, reasons: [`${f.path}: doesn't exist on main; use create`] };
    if (base.kind !== "text") return { ok: false, reasons: [`${f.path}: the current file isn't a text file the console can change`] };
    if (new TextEncoder().encode(base.text).length > MAX_PROPOSAL_FILE_BYTES) {
      return { ok: false, reasons: [`${f.path}: the current file is larger than 200 KB; change it in a normal session`] };
    }
    if (f.action === "update" && f.content === base.text) return { ok: false, reasons: [`${f.path}: the new content is the same as main`] };
    f.baseBlobSha = base.sha;
    f.baseContent = base.text;
  }

  const id = newProposalId(now);
  const record: StoredProposal = {
    version: CONTRACT_VERSION,
    id,
    agent: d.agent,
    createdAt: now.toISOString(),
    createdBy: d.sub,
    status: "pending",
    baseCommit: d.head,
    summary: parsed.data.summary,
    files,
    flags: [],
    approving: null,
    commitSha: null,
    commitUrl: null,
    audit: [{ at: now.toISOString(), event: "proposed", by: d.sub, detail: `agent ${d.agent}, ${files.length} file(s)` }],
  };
  StoredProposal.parse(record);
  let res: { modified: boolean };
  try {
    res = await d.store.setJSON(blobKeys.proposal(id), record, { onlyIfNew: true });
  } catch {
    throw new ProposalStoreError("write failed");
  }
  if (!res.modified) throw new ProposalStoreError("id collision");
  return { ok: true, id, record };
}

// ---------- approve ----------
export type DecisionOutcome =
  | { ok: true; record: StoredProposal }
  | { ok: false; code: ErrorCode; message: string; flags?: string[] };

export type ApproveDeps = {
  store: ProposalStore;
  sub: string;
  /** commitFiles bound to the GitHub config (throws GitHubError). */
  commit: (input: CommitInput) => Promise<CommitResult>;
  now?: () => Date;
  log?: (m: string) => void;
};

class LostOwnership extends Error {}

const fail = (code: ErrorCode, message: string, flags?: string[]): DecisionOutcome => (flags && flags.length ? { ok: false, code, message, flags } : { ok: false, code, message });

/** Approve one proposal: the server-side half of the pipeline after the guard. Never throws for expected states. */
export async function approveProposal(id: string, d: ApproveDeps): Promise<DecisionOutcome> {
  const clock = d.now ?? (() => new Date());
  const log = d.log ?? ((m: string) => console.error(m));
  const loaded = await loadProposal(d.store, id);
  if (!loaded) return fail("not_found", "We couldn't find that proposal.");

  // 1. Where is it now?
  const early = decideStart(loaded.record, clock());
  if (early) return early;

  // 2. pending | error | stale approving → approving (etag). Losing the race = someone else is approving.
  const attempt = randomUUID();
  const startedAt = clock().toISOString();
  const takeover = loaded.record.status === "approving";
  const approving: StoredProposal = {
    ...loaded.record,
    status: "approving",
    approving: { since: startedAt, attempt },
    audit: audit(loaded.record, { at: startedAt, event: takeover ? "approve_takeover" : "approve_started", by: d.sub }),
  };
  const wrote = await writeIfMatch(d.store, approving, loaded.etag);
  if (wrote === null) {
    const again = await loadProposal(d.store, id);
    if (again?.record.status === "committed") return { ok: true, record: again.record };
    return fail("approve_in_progress", "This proposal is being published right now.");
  }

  // 3. Re-read what is stored (strong) and work only from that.
  const current = await loadProposal(d.store, id);
  if (!current || current.record.status !== "approving" || current.record.approving?.attempt !== attempt) {
    return fail("approve_in_progress", "This proposal is being published right now.");
  }
  let { record, etag } = current;

  // 4. Re-run every allow-list and content check on the stored bytes. No bypass.
  const check = checkProposal({ summary: record.summary, files: checkableFiles(record.files) });
  const shapeProblem = fileInvariantProblem(record.files);
  if (!check.ok || shapeProblem) {
    const reasons = check.ok ? [shapeProblem ?? "invalid proposal"] : reasonsOf(check.errors);
    const pathy = !check.ok && check.errors.some((e) => e.code === "bad_path" || e.code === "duplicate_path" || e.code === "too_many_files");
    await finish(d.store, id, attempt, (r) => ({ ...r, status: "error", approving: null, flags: reasons, audit: audit(r, { at: clock().toISOString(), event: "approve_blocked", by: d.sub, detail: reasons[0] }) }));
    return fail(pathy ? "path_denied" : "content_flagged", "Not published. A safety check failed.", reasons);
  }

  // 5. Commit exactly those bytes. Write-ahead: record the head we commit on before writing to GitHub.
  let result: CommitResult;
  try {
    result = await d.commit({
      files: record.files.map((f) => ({
        path: f.path,
        action: f.action,
        ...(f.content === undefined ? {} : { content: f.content }),
        ...(f.baseBlobSha === undefined ? {} : { baseBlobSha: f.baseBlobSha }),
      })),
      agent: record.agent,
      summary: record.summary,
      proposalId: record.id,
      beforeCommit: async (head) => {
        const next: StoredProposal = { ...record, approving: { since: startedAt, attempt, head } };
        const e = await writeIfMatch(d.store, next, etag);
        if (e === null) throw new LostOwnership();
        record = next;
        etag = e;
      },
    });
  } catch (err) {
    if (err instanceof LostOwnership) return fail("approve_in_progress", "This proposal is being published right now.");
    const detail = err instanceof GitHubError ? err.logDetail : err instanceof Error ? err.name : "unknown";
    log(`approve failed: ${detail}`);
    await finish(d.store, id, attempt, (r) => ({ ...r, status: "error", approving: null, audit: audit(r, { at: clock().toISOString(), event: "approve_failed", by: d.sub, detail: detail.slice(0, 300) }) }));
    const message = err instanceof GitHubError && err.code === "github_config"
      ? "Publishing isn't set up on this site yet. Nothing was changed."
      : "Couldn't publish. Nothing was changed.";
    return fail("upstream_unavailable", message);
  }

  // 6. Store the outcome.
  const at = clock().toISOString();
  if (result.status === "conflict") {
    await finish(d.store, id, attempt, (r) => ({ ...r, status: "conflict", approving: null, audit: audit(r, { at, event: "conflict", by: d.sub, detail: result.reason.slice(0, 300) }) }));
    return fail("conflict", "Main changed since this was proposed, so nothing was published.");
  }
  const committed = await finish(d.store, id, attempt, (r) => ({
    ...r,
    status: "committed",
    approving: null,
    commitSha: result.sha,
    commitUrl: result.url,
    audit: audit(r, { at, event: result.alreadyCommitted ? "commit_found" : "committed", by: d.sub, detail: result.sha }),
  }));
  return { ok: true, record: committed ?? { ...record, status: "committed", approving: null, commitSha: result.sha, commitUrl: result.url } };
}

function decideStart(r: StoredProposal, now: Date): DecisionOutcome | null {
  switch (r.status) {
    case "committed":
      return { ok: true, record: r };
    case "rejected":
      return fail("already_decided", "This proposal was rejected.");
    case "conflict":
      return fail("conflict", "Main changed since this was proposed, so nothing was published.");
    case "approving": {
      const since = Date.parse(r.approving?.since ?? "");
      if (Number.isFinite(since) && now.getTime() - since < APPROVE_TAKEOVER_MS) {
        return fail("approve_in_progress", "This proposal is being published right now.");
      }
      return null; // stale: take over
    }
    case "pending":
    case "error":
      return null;
  }
}

function fileInvariantProblem(files: readonly StoredFile[]): string | null {
  for (const f of files) {
    if (f.action === "create" && f.baseBlobSha !== undefined) return `${f.path}: create must not have a base`;
    if (f.action !== "create" && f.baseBlobSha === undefined) return `${f.path}: missing base`;
    if (f.action === "delete" && f.content !== undefined) return `${f.path}: delete must not carry content`;
  }
  return null;
}

/**
 * Write the final state for OUR attempt. Retries on etag races (re-reading each time); gives up if another
 * attempt now owns the record. Returns the stored record, or null if it couldn't be written.
 */
async function finish(
  store: ProposalStore,
  id: string,
  attempt: string,
  next: (r: StoredProposal) => StoredProposal,
): Promise<StoredProposal | null> {
  for (let i = 0; i < 4; i++) {
    const cur = await loadProposal(store, id).catch(() => null);
    if (!cur || cur.record.status !== "approving" || cur.record.approving?.attempt !== attempt) return null;
    const rec = next(cur.record);
    if ((await writeIfMatch(store, rec, cur.etag).catch(() => null)) !== null) return rec;
  }
  return null;
}

// ---------- reject ----------
export async function rejectProposal(id: string, d: { store: ProposalStore; sub: string; now?: () => Date }): Promise<DecisionOutcome> {
  const clock = d.now ?? (() => new Date());
  for (let i = 0; i < 3; i++) {
    const loaded = await loadProposal(d.store, id);
    if (!loaded) return fail("not_found", "We couldn't find that proposal.");
    const r = loaded.record;
    if (r.status === "rejected") return { ok: true, record: r };
    if (r.status === "committed" || r.status === "approving") return fail("already_decided", "This proposal was already decided.");
    const next: StoredProposal = { ...r, status: "rejected", approving: null, audit: audit(r, { at: clock().toISOString(), event: "rejected", by: d.sub }) };
    if ((await writeIfMatch(d.store, next, loaded.etag)) !== null) return { ok: true, record: next };
  }
  return fail("approve_in_progress", "This proposal changed while rejecting. Reload and try again.");
}

// ---------- list ----------
/** Newest first, at most `limit`. Corrupt records are skipped. */
export async function listProposals(store: ProposalStore, limit = 100): Promise<StoredProposal[]> {
  let keys: string[];
  try {
    keys = (await store.list()).blobs.map((b) => b.key).filter((k) => SafeId.safeParse(k).success);
  } catch {
    throw new ProposalStoreError("list failed");
  }
  keys.sort().reverse(); // ids start with p-YYYYMMDD-, so this is roughly newest first
  const out: StoredProposal[] = [];
  for (const key of keys.slice(0, limit * 2)) {
    const loaded = await loadProposal(store, key).catch(() => null);
    if (loaded) out.push(loaded.record);
  }
  return out.sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0)).slice(0, limit);
}
