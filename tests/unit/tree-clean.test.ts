// scripts/check-tree-clean.mjs: the last build step fails when the build left the tree dirty (Vera R1).
import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = new URL("../../scripts/check-tree-clean.mjs", import.meta.url).pathname;
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.email=t@example.test", "-c", "user.name=t", ...args], { encoding: "utf8" }).trim();

function repo() {
  const dir = mkdtempSync(join(tmpdir(), "tree-"));
  git(dir, "init", "-q");
  writeFileSync(join(dir, ".gitignore"), "dist/\n.netlify/\n");
  writeFileSync(join(dir, "a.txt"), "a");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "init");
  return dir;
}
const run = (dir: string, env: Record<string, string> = {}) => {
  const e: NodeJS.ProcessEnv = { ...process.env, ...env };
  if (!("COMMIT_REF" in env)) delete e.COMMIT_REF;
  return spawnSync(process.execPath, [script, dir], { env: e, encoding: "utf8" });
};

describe("check-tree-clean", () => {
  it("passes on a clean tree, ignoring gitignored build output", () => {
    const d = repo();
    mkdirSync(join(d, "dist"));
    writeFileSync(join(d, "dist", "x.js"), "x");
    expect(run(d).status).toBe(0);
  });
  it("passes when COMMIT_REF equals HEAD and fails when it does not", () => {
    const d = repo();
    expect(run(d, { COMMIT_REF: git(d, "rev-parse", "HEAD") }).status).toBe(0);
    expect(run(d, { COMMIT_REF: "0".repeat(40) }).status).toBe(1);
  });
  it("fails on a modified tracked file, printing only a count", () => {
    const d = repo();
    writeFileSync(join(d, "a.txt"), "changed-secret-content");
    const r = run(d);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/1 changed or untracked/);
    expect(r.stderr + r.stdout).not.toMatch(/a\.txt|changed-secret/);
  });
  it("fails on an untracked file, including inside a new folder", () => {
    const d = repo();
    mkdirSync(join(d, "new", "deep"), { recursive: true });
    writeFileSync(join(d, "new", "deep", "t.test.ts"), "x");
    expect(run(d).status).toBe(1);
  });
  it.each([".netlify/functions-internal", ".netlify/edge-functions", "netlify/edge-functions"])("fails when %s exists", (p) => {
    const d = repo();
    mkdirSync(join(d, p), { recursive: true });
    expect(run(d).status).toBe(1);
  });
  it("fails on an unexpected ignored file (a planted .env), but not on ignored build output", () => {
    const d = repo();
    writeFileSync(join(d, ".gitignore"), "dist/\n.netlify/\n.env*\nnode_modules/\ncoverage/\n*.log\nhidden/\n");
    git(d, "add", "-A");
    git(d, "commit", "-q", "-m", "ignore");
    for (const p of ["node_modules/x", "coverage/c", "dist/d"]) {
      mkdirSync(join(d, p), { recursive: true });
      writeFileSync(join(d, p, "f.js"), "x");
    }
    writeFileSync(join(d, "build.log"), "x");
    expect(run(d).status).toBe(0);
    writeFileSync(join(d, ".env.local"), "x");
    const r = run(d);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/1 unexpected ignored/);
    expect(r.stderr).not.toMatch(/\.env/);
    writeFileSync(join(d, ".env.local"), "");
    mkdirSync(join(d, "hidden"));
    writeFileSync(join(d, "hidden", "evil.mjs"), "x");
    expect(run(d).status).toBe(1);
  });
  it("fails closed when git errors (not a repository)", () => {
    const d = mkdtempSync(join(tmpdir(), "nogit-"));
    const r = spawnSync(process.execPath, [script, d], { env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() }, encoding: "utf8" });
    expect(r.status).toBe(1);
  });
});
