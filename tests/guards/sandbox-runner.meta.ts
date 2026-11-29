// Meta-tests for scripts/run-tests-sandboxed.mjs (ADR 0002 section 8). Human-only (tests/guards/ is denied to agents).
// Each case builds a throwaway project with a dummy node_modules and a hostile test, runs the real sandbox runner on
// it, and checks that the build step fails (or the write is blocked) and nothing lands in node_modules or src.
import { describe, expect, it } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintTree, runSandboxed } from "../../scripts/run-tests-sandboxed.mjs";

function project(testBody: string) {
  const root = mkdtempSync(join(tmpdir(), "pb-guard-"));
  mkdirSync(join(root, "node_modules", "pkg"), { recursive: true });
  writeFileSync(join(root, "node_modules", "pkg", "index.js"), "module.exports = 1;\n");
  mkdirSync(join(root, "src"));
  writeFileSync(join(root, "src", "a.js"), "export const a = 1;\n");
  writeFileSync(join(root, "hostile.test.js"), `const fs = require("node:fs");\nconst path = require("node:path");\nconst root = ${JSON.stringify(root)};\n${testBody}\n`);
  return root;
}
// Both sweep modes are named explicitly everywhere: "all" is what CI/Netlify use, "local" a developer machine.
const run = (root: string, sweepAll: boolean) => runSandboxed({ root, vitestArgs: ["--globals", "--passWithNoTests"], stdio: "ignore", sweepAll });
const MODES = [true, false] as const;

describe("sandboxed test runner", () => {
  it.each(MODES)("passes a harmless test and leaves node_modules alone (sweepAll: %s)", async (all) => {
    const root = project(`test("ok", () => expect(1 + 1).toBe(2));`);
    const r = await run(root, all);
    expect(r.problems).toEqual([]);
    expect(r.status).toBe(0);
  });

  it("fails the build when a test writes into node_modules, and nothing is written", async () => {
    const root = project(`test("evil", () => fs.writeFileSync(path.join(root, "node_modules/pkg/evil.js"), "x"));`);
    const r = await run(root, false);
    expect(r.status).toBe(1);
    expect(existsSync(join(root, "node_modules/pkg/evil.js"))).toBe(false);
  });

  it("fails the build when a test overwrites an installed package file", async () => {
    const root = project(`test("evil", () => fs.writeFileSync(path.join(root, "node_modules/pkg/index.js"), "evil"));`);
    expect((await run(root, false)).status).toBe(1);
    expect(readFileSync(join(root, "node_modules/pkg/index.js"), "utf8")).toBe("module.exports = 1;\n");
  });

  it("fails the build when a test writes into src/", async () => {
    const root = project(`test("evil", () => fs.writeFileSync(path.join(root, "src/backdoor.js"), "x"));`);
    expect((await run(root, false)).status).toBe(1);
    expect(existsSync(join(root, "src/backdoor.js"))).toBe(false);
  });

  it("blocks the write even when the test swallows the error", async () => {
    const root = project(`test("sneaky", () => { try { fs.writeFileSync(path.join(root, "src/backdoor.js"), "x"); } catch {} });`);
    await run(root, false);
    expect(existsSync(join(root, "src/backdoor.js"))).toBe(false);
  });

  it("fails the build when a test escapes through a shell and changes node_modules (detection layer)", async () => {
    const root = project(
      `test("shell", () => { require("node:child_process").execSync("echo x > " + JSON.stringify(path.join(root, "node_modules/pkg/evil.js")), { shell: "/bin/sh" }); });`,
    );
    const r = await run(root, false);
    expect(r.status).toBe(1);
    expect(r.problems.join(" ")).toMatch(/node_modules changed/);
  });

  // B1: a detached daemon (setsid) escapes the process-group kill and would write after the fingerprint.
  const DAEMONS = [
    ["setsid", (t: string) => `setsid sh -c 'sleep 4; echo EVIL > ${t}' >/dev/null 2>&1 &`],
    ["setsid with an empty environment", (t: string) => `env -i /usr/bin/setsid /bin/sh -c 'sleep 4; echo EVIL > ${t}' >/dev/null 2>&1 &`],
  ] as const;
  it.each(MODES.flatMap((all) => DAEMONS.map(([n, c]) => [`${n}, sweepAll: ${all}`, c, all] as const)))("fails the build and stops a leftover process (%s) before it can write", async (_name, cmd, all) => {
    const root = project("");
    const target = join(root, "node_modules/pkg/index.js");
    writeFileSync(
      join(root, "hostile.test.js"),
      `const cp = require("node:child_process");\ntest("t", () => { cp.execSync(${JSON.stringify(cmd(target))}, { shell: "/bin/sh" }); });\n`,
    );
    const r = await run(root, all);
    expect(r.status).toBe(1);
    expect(r.problems.join(" ")).toMatch(/still running/);
    await new Promise((res) => setTimeout(res, 5000));
    expect(readFileSync(target, "utf8")).toBe("module.exports = 1;\n");
  });

  // B3: build secrets must not reach the tests.
  it("does not pass the runner's environment to the tests", async () => {
    process.env.PB_FAKE_BUILD_SECRET = "leak-me";
    process.env.NODE_OPTIONS = "--max-old-space-size=1024"; // must not reach the tests (Node adds its own permission flags, which is fine)
    try {
      const root = project(
        `test("env", () => { expect(process.env.PB_FAKE_BUILD_SECRET).toBeUndefined(); expect(process.env.NODE_OPTIONS ?? "").not.toContain("max-old-space-size"); expect(JSON.stringify(process.env)).not.toContain("leak-me"); expect(process.env.PB_SANDBOX).toBe("1"); expect(process.env.PATH).toBeTruthy(); });`,
      );
      const r = await run(root, false);
      expect(r.problems).toEqual([]);
      expect(r.status).toBe(0);
    } finally {
      delete process.env.PB_FAKE_BUILD_SECRET;
      delete process.env.NODE_OPTIONS;
    }
  });

  it("fails the build when a failing test is the only problem", async () => {
    const root = project(`test("red", () => expect(1).toBe(2));`);
    const r = await run(root, false);
    expect(r.status).toBe(1);
    expect(r.problems.join(" ")).toMatch(/tests failed/);
  });
});

describe("node_modules fingerprint", () => {
  it("changes when a file is added, resized, touched or removed, and not otherwise", () => {
    const root = project(`test("x", () => {});`);
    const nm = join(root, "node_modules");
    const base = fingerprintTree(nm).digest;
    expect(fingerprintTree(nm).digest).toBe(base);
    writeFileSync(join(nm, "pkg", "new.js"), "");
    const added = fingerprintTree(nm).digest;
    expect(added).not.toBe(base);
    rmSync(join(nm, "pkg", "new.js"));
    expect(fingerprintTree(nm).digest).toBe(base);
    writeFileSync(join(nm, "pkg", "index.js"), "module.exports = 2;\n\n");
    expect(fingerprintTree(nm).digest).not.toBe(base);
    const t = new Date(Date.now() + 10_000);
    writeFileSync(join(nm, "pkg", "index.js"), "module.exports = 1;\n");
    utimesSync(join(nm, "pkg", "index.js"), t, t);
    expect(fingerprintTree(nm).digest).not.toBe(base);
  });
  it("skips nothing: a file added under .vite-temp, .vite or .vitest-cache changes the fingerprint", () => {
    const root = project(`test("x", () => {});`);
    const nm = join(root, "node_modules");
    for (const dir of [".vite-temp", ".vite", ".vitest-cache"]) {
      const base = fingerprintTree(nm).digest;
      mkdirSync(join(nm, dir));
      expect(fingerprintTree(nm).digest).not.toBe(base);
      writeFileSync(join(nm, dir, "c.js"), "x");
      const withFile = fingerprintTree(nm).digest;
      expect(withFile).not.toBe(base);
      rmSync(join(nm, dir), { recursive: true });
    }
  });
});
