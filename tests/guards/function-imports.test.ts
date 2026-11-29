// Build guard for Vera's B4 (Wave 3 re-review). Human-only: tests/guards/ is denied to agents.
// Netlify Functions hold the secrets (Anthropic key, GitHub token). Any file they import, directly or
// through other imports, runs inside them. So every such file outside netlify/ must be write-denied to
// Agent Console proposals; otherwise an approved proposal would put agent-written code next to the secrets.
// This test walks the relative-import graph from netlify/functions/**/*.{mts,ts} and checks every file it
// reaches with the same checkPath the console uses. It runs in `npm test` (vitest.config.ts includes
// tests/guards/**/*.test.ts) and only reads files, so it works inside the sandbox.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import { checkPath } from "../../netlify/functions/_shared/allowlist";

const ROOT = new URL("../../", import.meta.url).pathname;

type Fs = { isFile: (rel: string) => boolean; read: (rel: string) => string };

const realFs: Fs = {
  isFile: (rel) => existsSync(ROOT + rel) && statSync(ROOT + rel).isFile(),
  read: (rel) => readFileSync(ROOT + rel, "utf8"),
};

/** Static `import … from`, `export … from`, side-effect `import "x"` and dynamic `import("x")`. */
const SPECIFIER =
  /\b(?:import|export)\s+(?:type\s+)?(?:[\w*{}\s,$]+?\s+from\s+)?["']([^"'\n]+)["']|\bimport\s*\(\s*["']([^"'\n]+)["']\s*[,)]/g;
/** A dynamic import we can't follow (computed specifier): the guard fails closed on it. */
const COMPUTED_IMPORT = /\bimport\s*\(\s*(?!["'][^"'\n]*["']\s*[,)])/;

/** Block comments and `//` line comments (not `://` in URLs), so a documented import("…") example isn't code. */
const stripComments = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:\\])\/\/.*$/gm, "$1");

const CODE_EXT = /\.(?:[cm]?[jt]sx?)$/;

/** Resolve a relative specifier like TypeScript/Vite do: exact file, .js → .ts variants, extensions, index files. */
export function resolveImport(fromRel: string, spec: string, fs: Fs): string | null {
  const base = posix.normalize(posix.join(posix.dirname(fromRel), spec));
  const candidates: string[] = [base];
  const jsLike = /\.([cm]?)jsx?$/.exec(base);
  if (jsLike) {
    const stem = base.slice(0, -jsLike[0].length);
    candidates.push(`${stem}.${jsLike[1]}ts`, `${stem}.${jsLike[1]}tsx`, `${stem}.ts`, `${stem}.tsx`);
  }
  for (const ext of [".ts", ".mts", ".cts", ".tsx", ".js", ".mjs", ".cjs", ".jsx", ".json"]) candidates.push(base + ext);
  for (const ext of [".ts", ".mts", ".tsx", ".js", ".mjs"]) candidates.push(`${base}/index${ext}`);
  return candidates.find((c) => fs.isFile(c)) ?? null;
}

export type Graph = { files: Set<string>; unresolved: string[]; computed: string[] };

/** Every file reachable through relative imports from `entries` (repo-relative paths). */
export function importGraph(entries: readonly string[], fs: Fs): Graph {
  const files = new Set<string>();
  const unresolved: string[] = [];
  const computed: string[] = [];
  const queue = [...entries];
  while (queue.length) {
    const file = queue.shift() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!CODE_EXT.test(file)) continue; // JSON and other data: no imports to follow
    const text = fs.read(file);
    if (COMPUTED_IMPORT.test(stripComments(text))) computed.push(file);
    // Specifiers are read from the full text, comments included: a commented import can only add files (stricter).
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1] ?? m[2] ?? "";
      if (!spec.startsWith(".") && !spec.startsWith("/")) continue; // packages and node: builtins
      const target = spec.startsWith("/") ? null : resolveImport(file, spec, fs);
      if (target === null) unresolved.push(`${file} → ${spec}`);
      else if (!files.has(target)) queue.push(target);
    }
  }
  return { files, unresolved, computed };
}

/** Files in the graph that an Agent Console proposal could write (must be empty). */
export function agentEditable(graph: Graph): string[] {
  return [...graph.files].filter((f) => !f.startsWith("netlify/") && checkPath(f) === null).sort();
}

function functionEntries(): string[] {
  const out: string[] = [];
  const walk = (rel: string) => {
    for (const e of readdirSync(ROOT + rel, { withFileTypes: true })) {
      const child = `${rel}/${e.name}`;
      if (e.isDirectory()) walk(child);
      else if (/\.(?:mts|ts)$/.test(e.name)) out.push(child);
    }
  };
  walk("netlify/functions");
  return out.sort();
}

describe("Netlify Functions import only human-only code (B4)", () => {
  const entries = functionEntries();
  const graph = importGraph(entries, realFs);

  it("finds the functions and follows their imports out of netlify/", () => {
    expect(entries.length).toBeGreaterThan(0);
    expect([...graph.files].some((f) => !f.startsWith("netlify/"))).toBe(true);
  });

  it("resolves every relative import (an unresolved one could hide an agent-editable file)", () => {
    expect(graph.unresolved).toEqual([]);
  });

  it("has no dynamic import with a computed specifier", () => {
    expect(graph.computed).toEqual([]);
  });

  it("every reachable file outside netlify/ is write-denied to the Agent Console", () => {
    expect(agentEditable(graph)).toEqual([]);
  });

  it("covers the B4 files today", () => {
    for (const f of ["src/lib/match.ts", "src/lib/ingredients.ts", "src/data/classic-picks.ts"]) {
      if (graph.files.has(f)) expect(checkPath(f), f).not.toBeNull();
    }
  });
});

describe("the guard itself", () => {
  const fake = (files: Record<string, string>): Fs => ({
    isFile: (rel) => rel in files,
    read: (rel) => files[rel] ?? "",
  });

  it("would fail if a function imported an agent-editable file, through any import form", () => {
    const fs = fake({
      "netlify/functions/x.mts": 'import { a } from "./_shared/y.js";\nexport { b } from "../../src/shared/contracts/z";',
      "netlify/functions/_shared/y.ts": 'import "../../../src/lib/helper.js";\nconst w = await import("../../../src/views");',
      "src/shared/contracts/z.ts": 'import type { T } from "../../lib/types";',
      "src/lib/helper.ts": "export const h = 1;",
      "src/views/index.ts": "export const v = 1;",
      "src/lib/types.ts": "export type T = 1;",
    });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(graph.unresolved).toEqual([]);
    expect(agentEditable(graph)).toEqual(["src/lib/helper.ts", "src/lib/types.ts", "src/views/index.ts"]);
  });

  it("reports unresolved and computed imports instead of skipping them", () => {
    const fs = fake({ "netlify/functions/x.mts": 'import { a } from "../../src/missing";\nconst m = await import(name);' });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(graph.unresolved).toEqual(["netlify/functions/x.mts → ../../src/missing"]);
    expect(graph.computed).toEqual(["netlify/functions/x.mts"]);
  });

  it("ignores package and node: imports", () => {
    const fs = fake({ "netlify/functions/x.mts": 'import { z } from "zod";\nimport { posix } from "node:path";' });
    expect([...importGraph(["netlify/functions/x.mts"], fs).files]).toEqual(["netlify/functions/x.mts"]);
  });
});
