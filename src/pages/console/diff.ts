// Line diff for the proposal page: pure functions, text in, rows out (rendering is in proposal-page.ts).
// Common prefix/suffix are trimmed first; the middle uses an LCS table when it is small enough, else it is
// shown as "all removed, then all added" (still correct, just less tidy).

export type DiffRow =
  | { kind: "context"; text: string; oldNo: number; newNo: number }
  | { kind: "add"; text: string; newNo: number }
  | { kind: "del"; text: string; oldNo: number };

export type Hunk = { header: string; rows: DiffRow[] };

const MAX_LCS_CELLS = 4_000_000;

export function splitLines(text: string | null): string[] {
  if (text === null || text === "") return [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Every row of the diff, in order. */
export function diffLines(oldText: string | null, newText: string | null): DiffRow[] {
  const a = splitLines(oldText);
  const b = splitLines(newText);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  const rows: DiffRow[] = [];
  for (let i = 0; i < start; i++) rows.push({ kind: "context", text: a[i] ?? "", oldNo: i + 1, newNo: i + 1 });
  rows.push(...middle(a, b, start, endA, endB));
  for (let i = endA, j = endB; i < a.length; i++, j++) rows.push({ kind: "context", text: a[i] ?? "", oldNo: i + 1, newNo: j + 1 });
  return rows;
}

function middle(a: string[], b: string[], start: number, endA: number, endB: number): DiffRow[] {
  const n = endA - start;
  const m = endB - start;
  const rows: DiffRow[] = [];
  if (n === 0 || m === 0 || n * m > MAX_LCS_CELLS) {
    for (let i = start; i < endA; i++) rows.push({ kind: "del", text: a[i] ?? "", oldNo: i + 1 });
    for (let j = start; j < endB; j++) rows.push({ kind: "add", text: b[j] ?? "", newNo: j + 1 });
    return rows;
  }
  // lcs[i][j] = LCS length of a[start+i..endA) and b[start+j..endB)
  const w = m + 1;
  const lcs = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i * w + j] = a[start + i] === b[start + j] ? (lcs[(i + 1) * w + j + 1] ?? 0) + 1 : Math.max(lcs[(i + 1) * w + j] ?? 0, lcs[i * w + j + 1] ?? 0);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[start + i] === b[start + j]) {
      rows.push({ kind: "context", text: a[start + i] ?? "", oldNo: start + i + 1, newNo: start + j + 1 });
      i++;
      j++;
    } else if (j < m && (i === n || (lcs[i * w + j + 1] ?? 0) >= (lcs[(i + 1) * w + j] ?? 0))) {
      rows.push({ kind: "add", text: b[start + j] ?? "", newNo: start + j + 1 });
      j++;
    } else {
      rows.push({ kind: "del", text: a[start + i] ?? "", oldNo: start + i + 1 });
      i++;
    }
  }
  return rows;
}

/** Group rows into hunks with `context` unchanged lines around each change, with `@@ -a,b +c,d @@` headers. */
export function toHunks(rows: DiffRow[], context = 3): Hunk[] {
  const changed = rows.map((r, i) => (r.kind === "context" ? -1 : i)).filter((i) => i >= 0);
  if (changed.length === 0) return [];
  const hunks: Hunk[] = [];
  let from = Math.max(0, (changed[0] ?? 0) - context);
  let to = Math.min(rows.length - 1, (changed[0] ?? 0) + context);
  const flush = () => {
    const slice = rows.slice(from, to + 1);
    const oldNos = slice.flatMap((r) => (r.kind === "add" ? [] : [r.oldNo]));
    const newNos = slice.flatMap((r) => (r.kind === "del" ? [] : [r.newNo]));
    const oldStart = oldNos[0] ?? 0;
    const newStart = newNos[0] ?? 0;
    hunks.push({ header: `@@ -${oldStart},${oldNos.length} +${newStart},${newNos.length} @@`, rows: slice });
  };
  for (const c of changed.slice(1)) {
    if (c - context <= to + 1) to = Math.min(rows.length - 1, c + context);
    else {
      flush();
      from = Math.max(0, c - context);
      to = Math.min(rows.length - 1, c + context);
    }
  }
  flush();
  return hunks;
}

export function countChanges(rows: DiffRow[]): { added: number; removed: number } {
  let added = 0;
  let removed = 0;
  for (const r of rows) {
    if (r.kind === "add") added++;
    else if (r.kind === "del") removed++;
  }
  return { added, removed };
}

/**
 * Make invisible or direction-changing characters visible (Trojan Source, threat model §13): bidi controls,
 * zero-width characters and C0/C1 controls (except tab) become ⟦U+XXXX⟧.
 */
export function visible(text: string): string {
  // eslint-disable-next-line no-control-regex -- showing control characters is the point
  return text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, (c) => `⟦U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, "0")}⟧`);
}
