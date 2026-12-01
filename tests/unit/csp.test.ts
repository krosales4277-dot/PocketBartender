// Build-time CSP step (scripts/write-csp.mjs): only our exact Supabase origin may reach connect-src (D7).
import { describe, expect, it } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { supabaseOrigin, addConnectSrc } from "../../scripts/write-csp.mjs";

const GOOD = "https://abcdefghijklmnopqrst.supabase.co";
const base = readFileSync(new URL("../../public/_headers", import.meta.url), "utf8");
const connect = (h: string) => /Content-Security-Policy:.*?connect-src([^;\n]*)/.exec(h)?.[1]?.trim().split(/\s+/);

describe("supabaseOrigin", () => {
  it("returns null when unset or blank", () => {
    expect(supabaseOrigin({})).toBeNull();
    expect(supabaseOrigin({ SUPABASE_URL: "  " })).toBeNull();
  });
  it("accepts the exact origin from either variable", () => {
    expect(supabaseOrigin({ SUPABASE_URL: GOOD })).toBe(GOOD);
    expect(supabaseOrigin({ VITE_SUPABASE_URL: GOOD })).toBe(GOOD);
  });
  it.each([
    ["http", "http://abcdefghijklmnopqrst.supabase.co"],
    ["wildcard", "https://*.supabase.co"],
    ["bare domain", "https://supabase.co"],
    ["lookalike suffix", "https://abcdefghijklmnopqrst.supabase.co.evil.com"],
    ["lookalike prefix", "https://evil.com/https://abcdefghijklmnopqrst.supabase.co"],
    ["userinfo trick", "https://abcdefghijklmnopqrst.supabase.co@evil.com"],
    ["other host", "https://abcdefghijklmnopqrst.supabase.com"],
    ["path", `${GOOD}/rest/v1`],
    ["port", `${GOOD}:443`],
    ["uppercase ref", "https://ABCDEFGHIJKLMNOPQRST.supabase.co"],
    ["short ref", "https://abc.supabase.co"],
    ["semicolon injection", `${GOOD}; script-src *`],
    ["space injection", `${GOOD} https://evil.com`],
    ["placeholder", "https://<project-ref>.supabase.co"],
  ])("rejects %s", (_n, url) => {
    expect(() => supabaseOrigin({ SUPABASE_URL: url })).toThrow();
  });
  it("forgives a trailing slash, surrounding spaces and quotes, and returns the bare origin", () => {
    expect(supabaseOrigin({ SUPABASE_URL: `${GOOD}/` })).toBe(GOOD);
    expect(supabaseOrigin({ SUPABASE_URL: `  "${GOOD}/"  ` })).toBe(GOOD);
    expect(supabaseOrigin({ SUPABASE_URL: `${GOOD}/`, VITE_SUPABASE_URL: GOOD })).toBe(GOOD);
  });
  it("still rejects a path after the origin even with a trailing slash", () => {
    expect(() => supabaseOrigin({ SUPABASE_URL: `${GOOD}/rest/` })).toThrow();
  });
  it("rejects two different values", () => {
    expect(() => supabaseOrigin({ SUPABASE_URL: GOOD, VITE_SUPABASE_URL: "https://zzzzzzzzzzzzzzzzzzzz.supabase.co" })).toThrow();
  });
});

describe("addConnectSrc", () => {
  it("leaves headers untouched without an origin", () => {
    expect(addConnectSrc(base, null)).toBe(base);
  });
  it("adds the origin once, after 'self', and changes nothing else", () => {
    const out = addConnectSrc(base, GOOD);
    expect(connect(out)).toEqual(["'self'", GOOD]);
    expect(addConnectSrc(out, GOOD)).toBe(out);
    expect(out.replace(` ${GOOD}`, "")).toBe(base);
  });
  it("fails when there is no connect-src", () => {
    expect(() => addConnectSrc("/*\n  X-Test: 1\n", GOOD)).toThrow();
  });
  it("fails when _headers has more than one CSP line, even without an origin", () => {
    const two = `${base}\n/other\n  Content-Security-Policy: default-src 'self'; connect-src 'self'\n`;
    expect(() => addConnectSrc(two, GOOD)).toThrow(/more than one/);
    expect(() => addConnectSrc(two, null)).toThrow(/more than one/);
  });
  it("fails when the origin would appear twice or the CSP has a wildcard", () => {
    expect(() => addConnectSrc(`${base}\n# note ${GOOD}\n`, GOOD)).toThrow(/exactly once/);
    expect(() => addConnectSrc(base.replace("font-src 'self'", "font-src *"), GOOD)).toThrow(/wildcard/);
  });
});

describe("write-csp CLI", () => {
  const script = new URL("../../scripts/write-csp.mjs", import.meta.url).pathname;
  const run = (supabaseUrl: string | undefined) => {
    const dir = mkdtempSync(join(tmpdir(), "csp-"));
    writeFileSync(join(dir, "_headers"), base);
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.SUPABASE_URL;
    delete env.VITE_SUPABASE_URL;
    if (supabaseUrl) env.SUPABASE_URL = supabaseUrl;
    const r = spawnSync(process.execPath, [script, dir], { env, encoding: "utf8" });
    return { status: r.status, headers: readFileSync(join(dir, "_headers"), "utf8") };
  };
  it("does nothing when unset", () => {
    const r = run(undefined);
    expect(r.status).toBe(0);
    expect(r.headers).toBe(base);
  });
  it("writes the origin for a valid URL", () => {
    const r = run(GOOD);
    expect(r.status).toBe(0);
    expect(connect(r.headers)).toEqual(["'self'", GOOD]);
  });
  it("fails the build and leaves headers alone for a bad URL", () => {
    const r = run("https://*.supabase.co");
    expect(r.status).toBe(1);
    expect(r.headers).toBe(base);
  });
  it("a production build without Supabase passes and keeps connect-src 'self'", () => {
    const r = run(undefined);
    expect(r.status).toBe(0);
    expect(connect(r.headers)).toEqual(["'self'"]);
  });
  it("fails when dist/_headers is missing", () => {
    const dir = mkdtempSync(join(tmpdir(), "csp-"));
    expect(() => execFileSync(process.execPath, [script, dir], { stdio: "pipe" })).toThrow();
  });
});
