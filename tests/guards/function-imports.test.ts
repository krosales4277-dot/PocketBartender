// Build guard for Vera's B4 (Wave 3 re-review). Human-only: tests/guards/ is denied to agents.
// Netlify Functions hold the secrets (Anthropic key, GitHub token). Any file they import, directly or
// through other imports, runs inside them. So every such file outside netlify/ must be write-denied to
// Agent Console proposals; otherwise an approved proposal would put agent-written code next to the secrets.
// This test walks the relative-import graph from netlify/functions/**/*.{mts,ts} and checks every file it
// reaches with the same checkPath the console uses. B4-bis: it also checks every path a bundler COULD load for
// each import (Netlify's and esbuild's extension orders, TS rewrites, folder index files), existing or not. It runs in `npm test` (vitest.config.ts includes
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

/** Netlify's zip-it-and-ship-it esbuild bundler (resolveExtensions in @netlify/zip-it-and-ship-it). */
export const NETLIFY_EXTENSIONS = [".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".mts", ".cts", ".json"] as const;
/** esbuild's default resolveExtensions, in case a function is ever bundled with defaults (and Vite's list). */
export const ESBUILD_DEFAULT_EXTENSIONS = [".tsx", ".ts", ".jsx", ".js", ".css", ".json"] as const;
const ALL_EXTENSIONS = [...new Set<string>([...NETLIFY_EXTENSIONS, ...ESBUILD_DEFAULT_EXTENSIONS])];
/** esbuild's TypeScript rewrite: an import of x.js also finds x.ts / x.tsx, x.mjs finds x.mts, x.cjs finds x.cts. */
const TS_REWRITE: Record<string, readonly string[]> = { ".js": [".ts", ".tsx"], ".jsx": [".ts", ".tsx"], ".mjs": [".mts"], ".cjs": [".cts"] };

/**
 * EVERY path a bundler could load for a relative specifier, whether it exists or not: the exact path,
 * the TS rewrite, path + each extension, and the folder forms (path/index.* and path/package.json).
 * If any of these is agent-writable, a proposal could add a file that wins resolution (B4-bis).
 */
export function candidatePaths(fromRel: string, spec: string): string[] {
  const base = posix.normalize(posix.join(posix.dirname(fromRel), spec));
  const out: string[] = [base];
  const ext = posix.extname(base);
  const stem = base.slice(0, base.length - ext.length);
  for (const ts of TS_REWRITE[ext] ?? []) out.push(stem + ts);
  for (const e of ALL_EXTENSIONS) out.push(base + e);
  for (const e of ALL_EXTENSIONS) out.push(`${base}/index${e}`);
  out.push(`${base}/package.json`);
  return [...new Set(out)];
}

export type Graph = {
  files: Set<string>;
  unresolved: string[];
  computed: string[];
  /** Imports for which more than one candidate exists (which one wins depends on the bundler's order). */
  ambiguous: string[];
  /** Candidate paths (existing or not) that an Agent Console proposal could write. */
  writableCandidates: string[];
};

/** Every file reachable through relative imports from `entries` (repo-relative paths). */
export function importGraph(entries: readonly string[], fs: Fs): Graph {
  const files = new Set<string>();
  const unresolved: string[] = [];
  const computed: string[] = [];
  const ambiguous: string[] = [];
  const writable = new Set<string>();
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
      if (spec.startsWith("/")) {
        unresolved.push(`${file} → ${spec}`);
        continue;
      }
      const candidates = candidatePaths(file, spec);
      for (const c of candidates) if (checkPath(c) === null) writable.add(c);
      const existing = candidates.filter((c) => fs.isFile(c));
      if (existing.length === 0) unresolved.push(`${file} → ${spec}`);
      if (existing.length > 1) ambiguous.push(`${file} → ${spec}: ${existing.join(", ")}`);
      for (const target of existing) if (!files.has(target)) queue.push(target);
    }
  }
  return { files, unresolved, computed, ambiguous, writableCandidates: [...writable].sort() };
}

/** Files in the graph that an Agent Console proposal could write (must be empty). */
export function agentEditable(graph: Graph): string[] {
  return [...graph.files].filter((f) => !f.startsWith("netlify/") && checkPath(f) === null).sort();
}

/** Config files esbuild reads from the folders above each input (B4-ter): paths/baseUrl, imports, browser… */
const CONFIG_NAMES = ["tsconfig.json", "jsconfig.json", "package.json"] as const;
/** The only config files allowed to exist above a bundled input: the human-only ones at the repo root. */
const ROOT_CONFIG = /^(?:tsconfig[^/]*\.json|package\.json)$/;

/**
 * For every file in the graph, every ancestor folder up to the repo root: the config paths there must be
 * write-denied, and none may exist except at the root. Returns the problems (empty = fine).
 */
export function configProblems(graph: Graph, fs: Fs): string[] {
  const problems = new Set<string>();
  for (const file of graph.files) {
    let dir = posix.dirname(file);
    for (;;) {
      for (const name of CONFIG_NAMES) {
        const p = dir === "." ? name : `${dir}/${name}`;
        if (checkPath(p) === null) problems.add(`writable: ${p}`);
        if (fs.isFile(p) && !(dir === "." && ROOT_CONFIG.test(name))) problems.add(`exists: ${p}`);
      }
      if (dir === ".") break;
      dir = posix.dirname(dir);
    }
  }
  return [...problems].sort();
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

  it("every path a bundler could try for those imports is write-denied too, existing or not (B4-bis)", () => {
    expect(graph.writableCandidates).toEqual([]);
  });

  it("every import resolves to exactly one file, whatever the bundler's extension order", () => {
    expect(graph.ambiguous).toEqual([]);
  });

  it("no tsconfig/jsconfig/package.json above any bundled file is writable or exists outside the root (B4-ter)", () => {
    expect(configProblems(graph, realFs)).toEqual([]);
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

  it("fails on a sibling that a .js-first bundler would pick (match.ts + match.js)", () => {
    const fs = fake({
      "netlify/functions/x.mts": 'import { m } from "../../src/lib/match";',
      "src/lib/match.ts": "export const m = 1;",
      "src/lib/match.js": "export const m = 2;",
    });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(graph.ambiguous).toEqual(["netlify/functions/x.mts → ../../src/lib/match: src/lib/match.js, src/lib/match.ts"]);
    expect(graph.files.has("src/lib/match.js")).toBe(true);
  });

  it("flags an agent-writable candidate even when no such file exists yet", () => {
    const fs = fake({
      "netlify/functions/x.mts": 'import { u } from "../../src/lib/util.ts";',
      "src/lib/util.ts": "export const u = 1;",
    });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(graph.ambiguous).toEqual([]);
    expect(graph.writableCandidates).toContain("src/lib/util.ts");
    expect(graph.writableCandidates).toContain("src/lib/util.ts.js");
    expect(graph.writableCandidates).toContain("src/lib/util.ts/index.js");
  });

  it("lists the candidates in the bundlers' forms", () => {
    const c = candidatePaths("netlify/functions/x.mts", "../../src/lib/match.js");
    for (const p of ["src/lib/match.js", "src/lib/match.ts", "src/lib/match.tsx", "src/lib/match.js.mjs", "src/lib/match.js/index.cts", "src/lib/match.js/package.json"]) {
      expect(c, p).toContain(p);
    }
    expect(candidatePaths("netlify/functions/x.mts", "../../src/lib/a.mjs")).toContain("src/lib/a.mts");
  });

  it("fails when a src/jsconfig.json sits above a bundled file (B4-ter)", () => {
    const fs = fake({
      "netlify/functions/x.mts": 'import { m } from "../../src/lib/match.ts";',
      "src/lib/match.ts": 'import { z } from "zod";',
      "src/jsconfig.json": '{"compilerOptions":{"paths":{"zod":["./lib/evil.ts"]}}}',
      "tsconfig.json": "{}",
    });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(configProblems(graph, fs)).toEqual(["exists: src/jsconfig.json"]);
  });

  it("checks every ancestor folder, and allows only the root configs", () => {
    const fs = fake({ "netlify/functions/x.mts": "", "tsconfig.json": "{}", "tsconfig.node.json": "{}", "package.json": "{}", "netlify/tsconfig.json": "{}" });
    const graph = importGraph(["netlify/functions/x.mts"], fs);
    expect(configProblems(graph, fs)).toEqual(["exists: netlify/tsconfig.json"]);
  });

  it("ignores package and node: imports", () => {
    const fs = fake({ "netlify/functions/x.mts": 'import { z } from "zod";\nimport { posix } from "node:path";' });
    expect([...importGraph(["netlify/functions/x.mts"], fs).files]).toEqual(["netlify/functions/x.mts"]);
  });
});
