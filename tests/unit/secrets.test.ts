import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { SECRET_PATTERNS, findSecrets, findTokens, isPublishableKey } from "../../scripts/secret-patterns.mjs";
import { checkKeys } from "../../scripts/check-supabase-key.mjs";

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (role: string) => `eyJ${b64({ alg: "HS256" }).slice(3)}.${b64({ role, iss: "x" })}.sig_nature`;
const P = (...parts: string[]) => parts.join(""); // build token-looking strings without committing one

describe("dist secret grep (broad substrings)", () => {
  it("covers the required prefixes and names", () => {
    expect(SECRET_PATTERNS).toHaveLength(8);
    for (const needed of ["ANTHROPIC_API_KEY", "GITHUB_TOKEN", "-----BEGIN"]) expect(SECRET_PATTERNS).toContain(needed);
  });
  it("flags each pattern and passes clean text", () => {
    for (const p of SECRET_PATTERNS) expect(findSecrets(`const k = "${p}EXAMPLE";`)).toEqual([p]);
    expect(findSecrets("const k = 'hello';")).toEqual([]);
  });
});

describe("full-token regexes", () => {
  it("flags real-looking tokens but not bare prefixes", () => {
    expect(findTokens(P("sk-", "ant-", "api03-", "A".repeat(30)))).toContain("Anthropic key");
    expect(findTokens(P("github_", "pat_", "1".repeat(30)))).toContain("GitHub fine-grained token");
    expect(findTokens(P("gh", "p_", "a".repeat(36)))).toContain("GitHub token");
    expect(findTokens(P("sb_", "secret_", "a".repeat(30)))).toContain("Supabase secret key");
    expect(findTokens(P("-----", "BEGIN RSA PRIVATE KEY-----"))).toContain("private key block");
    expect(findTokens(jwt("service_role"))).toContain("service-role JWT");
    expect(findTokens("we never put sk-ant- keys here; gh p_ is a prefix; role anon " + jwt("anon"))).toEqual([]);
  });
});

describe("publishable key check", () => {
  it("accepts sb_publishable_ keys and anon JWTs only", () => {
    expect(isPublishableKey("sb_publishable_AbC-123_x")).toBe(true);
    expect(isPublishableKey(jwt("anon"))).toBe(true);
    expect(isPublishableKey(jwt("service_role"))).toBe(false);
    expect(isPublishableKey(P("sb_", "secret_", "abc123"))).toBe(false);
    expect(isPublishableKey("sb_publishable_")).toBe(false);
    expect(isPublishableKey("something-else")).toBe(false);
  });
  it("passes when unset, when valid and equal; fails when invalid or different", () => {
    expect(checkKeys({})).toEqual([]);
    expect(checkKeys({ VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_a", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_a" })).toEqual([]);
    expect(checkKeys({ VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_a", SUPABASE_PUBLISHABLE_KEY: "sb_publishable_b" })).toHaveLength(1);
    expect(checkKeys({ VITE_SUPABASE_PUBLISHABLE_KEY: jwt("service_role") })).toHaveLength(1);
    expect(checkKeys({ SUPABASE_PUBLISHABLE_KEY: "nope" })).toHaveLength(1);
  });
  it("never prints the value", () => {
    const secret = P("sb_", "secret_", "topsecretvalue123");
    const r = spawnSync(process.execPath, [new URL("../../scripts/check-supabase-key.mjs", import.meta.url).pathname], {
      env: { ...process.env, VITE_SUPABASE_PUBLISHABLE_KEY: secret }, encoding: "utf8",
    });
    expect(r.status).toBe(1);
    expect(r.stderr + r.stdout).not.toContain("topsecretvalue123");
  });
});

describe("check-secrets CLI", () => {
  const script = new URL("../../scripts/check-secrets.mjs", import.meta.url).pathname;
  const make = (files: Record<string, string>) => {
    const root = mkdtempSync(join(tmpdir(), "secrets-"));
    mkdirSync(join(root, "dist"));
    writeFileSync(join(root, "dist", "index.html"), "<html></html>");
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), text);
    }
    return root;
  };
  const run = (root: string) => spawnSync(process.execPath, [script, join(root, "dist"), root], { encoding: "utf8" });

  it("passes on a clean tree", () => {
    expect(run(make({ ".claude/agents/a.md": "talks about sk-ant- prefixes" })).status).toBe(0);
  });
  it.each([
    ["dist substring", { "dist/app.js": "x ANTHROPIC_API_KEY y" }],
    ["dist service_role JWT", { "dist/app.js": `k="${jwt("service_role")}"` }],
    ["agent file token", { ".claude/agents/a.md": P("sk-", "ant-", "api03-", "B".repeat(30)) }],
    ["skill token", { ".claude/skills/x/SKILL.md": P("github_", "pat_", "2".repeat(30)) }],
    ["knowledge docs token", { "knowledge/felix/docs/n.md": P("gh", "p_", "c".repeat(36)) }],
    ["knowledge example token", { "knowledge/felix/examples/e.ts": P("sb_", "secret_", "d".repeat(30)) }],
    ["function code private key", { "netlify/functions/f.mts": P("-----", "BEGIN PRIVATE KEY-----") }],
  ])("fails on %s", (_n, files) => {
    const r = run(make(files));
    expect(r.status).toBe(1);
    expect(r.stderr).not.toMatch(/B{20}|c{30}|d{30}|2{30}/);
  });
});
