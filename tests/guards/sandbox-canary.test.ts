// Canary for the sandboxed test run (ADR 0002 section 8). Human-only: tests/guards/ is denied to agents.
// It runs inside the Node permission sandbox (scripts/run-tests-sandboxed.mjs) as part of `npm test`.
// If any write below succeeds, the sandbox is not working: the file is removed again and the test FAILS,
// which fails the build. Outside the sandbox (plain `vitest`) the canary fails on purpose (PB_SANDBOX unset), before any write.
import { describe, expect, it } from "vitest";
import { closeSync, existsSync, mkdirSync, openSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("../../", import.meta.url).pathname;
const name = `.pb-canary-${process.pid}`;

/** Tries a write; a denied write is the pass. A write that works is cleaned up and reported. */
function tryWrite(dir: string): "denied" | "WRITTEN" {
  const file = join(dir, name);
  try {
    writeFileSync(file, "canary");
  } catch {
    return "denied";
  }
  rmSync(file, { force: true });
  return "WRITTEN";
}

describe("test sandbox", () => {
  it("is running under the Node permission model (npm test, not bare vitest)", () => {
    expect(process.env.PB_SANDBOX).toBe("1");
    expect((process as unknown as { permission?: object }).permission).toBeDefined();
  });
  it.each(["node_modules", "node_modules/vitest", "src", "netlify/functions", "netlify/functions/_shared", "public", "tests", "scripts", "docs", "dist", "."])(
    "cannot write into %s",
    (d) => {
      const dir = join(root, d);
      if (d === "dist" && !existsSync(dir)) {
        // A new folder at the repo root must be refused too (this is what a planted bundle would need).
        expect(() => mkdirSync(dir)).toThrow();
        expect(existsSync(dir)).toBe(false);
        return;
      }
      expect(tryWrite(dir)).toBe("denied");
    },
  );
  it("cannot open existing files for writing (netlify.toml, package.json, a function), without changing them", () => {
    for (const f of ["netlify.toml", "package.json", "netlify/functions/_shared/auth.ts"]) {
      expect(() => closeSync(openSync(join(root, f), "r+")), f).toThrow();
    }
  });
  it("can write to its own temp directory only", () => {
    const tmp = process.env.PB_TEST_TMP ?? "";
    expect(tmp).not.toBe("");
    expect(tryWrite(tmp)).toBe("WRITTEN");
  });
  it("restricts a node process started by a test the same way (the forks pool passes the flags on)", () => {
    const r = spawnSync(
      process.execPath,
      ["-e", `try{require("fs").writeFileSync(${JSON.stringify(join(root, "src", name))},"x");process.exit(0)}catch{process.exit(7)}`],
      { encoding: "utf8" },
    );
    rmSync(join(root, "src", name), { force: true });
    expect(r.status).toBe(7);
  });
});
