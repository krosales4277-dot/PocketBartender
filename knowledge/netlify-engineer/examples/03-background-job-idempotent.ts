// Example 3: background function + Blobs job record, safe under Netlify's automatic retries
// (retry after 1 min, then 2 min). Docs: ../docs/netlify-background-functions.md, ../docs/netlify-blobs.md
// Run: node 03-background-job-idempotent.ts
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

/** In-memory stand-in implementing the documented getStore() options we rely on. */
function store() {
  const data = new Map<string, { value: any; etag: string }>();
  return {
    async setJSON(key: string, value: unknown, o: { onlyIfNew?: boolean; onlyIfMatch?: string } = {}) {
      const cur = data.get(key);
      if (o.onlyIfNew && cur) return { modified: false };
      if (o.onlyIfMatch && cur?.etag !== o.onlyIfMatch) return { modified: false };
      const etag = randomUUID(); data.set(key, { value: structuredClone(value), etag }); return { modified: true, etag };
    },
    async getWithMetadata(key: string, _o: { type: "json"; consistency: "strong" }) {
      const cur = data.get(key); return cur ? { data: structuredClone(cur.value), etag: cur.etag, metadata: {} } : null;
    },
  };
}
type Job = { status: "queued" | "running" | "done" | "error"; events: string[]; proposalIds: string[] };

// POST /api/console/jobs  (sync): create the record, kick the background function with only the id.
export async function createJob(jobs: ReturnType<typeof store>, kick: (id: string) => Promise<void>) {
  const id = randomUUID();
  await jobs.setJSON(id, { status: "queued", events: [], proposalIds: [] } satisfies Job, { onlyIfNew: true });
  await kick(id);                        // fetch('/.netlify/functions/agent-run-background', { headers: { 'x-internal': secret }, body: id })
  return id;
}

// agent-run-background (config.background = true): idempotent claim → work → finish.
export async function runJob(jobs: ReturnType<typeof store>, id: string, work: (log: (e: string) => void) => Promise<string[]>) {
  const rec = await jobs.getWithMetadata(id, { type: "json", consistency: "strong" });
  if (!rec || rec.data.status !== "queued") return "skipped";                       // a retry after success/claim
  const claim = await jobs.setJSON(id, { ...rec.data, status: "running" }, { onlyIfMatch: rec.etag });
  if (!claim.modified) return "skipped";                                            // another invocation won the race
  const events: string[] = [];
  try {
    const proposalIds = await work(e => events.push(e));
    await jobs.setJSON(id, { status: "done", events, proposalIds } satisfies Job);
    return "done";
  } catch {
    await jobs.setJSON(id, { status: "error", events: [...events, "failed"], proposalIds: [] } satisfies Job);
    return "error";                                                                 // record the error; don't throw → no blind retry
  }
}

// --- prove it ---
const jobs = store(); let sideEffects = 0;
const work = async (log: (e: string) => void) => { log("reading src/lib/match.ts"); sideEffects++; return [`p_${sideEffects}`]; };
const id = await createJob(jobs, async () => {});
const [a, b] = await Promise.all([runJob(jobs, id, work), runJob(jobs, id, work)]); // duplicate/concurrent invocation
assert.deepEqual([a, b].sort(), ["done", "skipped"]);
assert.equal(await runJob(jobs, id, work), "skipped", "a later retry does nothing");
assert.equal(sideEffects, 1, "exactly one proposal created");
const final = (await jobs.getWithMetadata(id, { type: "json", consistency: "strong" }))!.data as Job;
assert.deepEqual(final, { status: "done", events: ["reading src/lib/match.ts"], proposalIds: ["p_1"] });
assert.ok(new TextEncoder().encode(JSON.stringify({ jobId: id })).length < 256 * 1024, "only the id crosses the 256 KB background payload limit");
console.log("PASS 03-background-job-idempotent: concurrent + retried invocations produce one result");
