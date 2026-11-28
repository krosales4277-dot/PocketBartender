// Checks the human-only Netlify files: CSP and security headers (security-expert checklist), SPA rewrites, manifest.
import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { TABS } from "../../src/lib/routes";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");
const headers = read("public/_headers");
const csp = /Content-Security-Policy:\s*(.+)/.exec(headers)?.[1] ?? "";
const directives = new Map(csp.split(";").map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map((d) => [d[0] as string, d.slice(1)]));

describe("public/_headers", () => {
  it("has a strict CSP", () => {
    expect(directives.get("default-src")).toEqual(["'self'"]);
    expect(directives.get("script-src")).toEqual(["'self'"]);
    expect(directives.get("object-src")).toEqual(["'none'"]);
    expect(directives.get("base-uri")).toEqual(["'self'"]);
    expect(directives.get("form-action")).toEqual(["'self'"]);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-inline|unsafe-eval/);
  });
  it("connect-src is self only, never a wildcard or a placeholder", () => {
    const connect = directives.get("connect-src") ?? [];
    expect(connect[0]).toBe("'self'");
    for (const src of connect.slice(1)) expect(src).toMatch(/^https:\/\/[a-z0-9]{20}\.supabase\.co$/);
    expect(csp).not.toMatch(/\*|project-ref|YOUR-/i);
  });
  it("sets nosniff, permissions policy, manifest type and no-cache for sw.js", () => {
    expect(headers).toMatch(/X-Content-Type-Options: nosniff/);
    expect(headers).toMatch(/Permissions-Policy: camera=\(self\), microphone=\(\), geolocation=\(\)/);
    expect(headers).toMatch(/\/manifest\.webmanifest\n\s+Content-Type: application\/manifest\+json/);
    expect(headers).toMatch(/\/sw\.js\n\s+Cache-Control: no-cache/);
  });
});

describe("public/_redirects", () => {
  const redirects = read("public/_redirects");
  it("rewrites every non-root app route to the shell with status 200", () => {
    for (const t of TABS.filter((t) => t.path !== "/")) {
      expect(redirects).toMatch(new RegExp(`^${t.path}\\s+/index\\.html\\s+200$`, "m"));
    }
  });
  it("has no catch-all that would serve HTML for /api/*", () => {
    expect(redirects).not.toMatch(/^\/\*\s/m);
  });
});

describe("manifest", () => {
  const m = JSON.parse(read("public/manifest.webmanifest")) as Record<string, unknown> & { icons: { src: string; sizes: string; purpose?: string }[] };
  it("meets the install checklist", () => {
    for (const k of ["id", "name", "short_name", "start_url", "scope", "display", "theme_color", "background_color"]) expect(m[k]).toBeTruthy();
    expect(m.display).toBe("standalone");
    expect(m.prefer_related_applications).toBeUndefined();
    expect(m.icons.some((i) => i.sizes === "192x192")).toBe(true);
    expect(m.icons.some((i) => i.sizes === "512x512" && i.purpose !== "maskable")).toBe(true);
    expect(m.icons.some((i) => i.sizes === "512x512" && i.purpose === "maskable")).toBe(true);
  });
  it("points only at icons that exist, with the stated size", () => {
    for (const i of m.icons) {
      const file = new URL(`../../public${i.src}`, import.meta.url);
      expect(existsSync(file)).toBe(true);
      const png = readFileSync(file);
      expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(i.sizes);
    }
    expect(readFileSync(new URL("../../public/icons/apple-touch-icon-180.png", import.meta.url)).readUInt32BE(16)).toBe(180);
  });
});

describe("netlify.toml", () => {
  const toml = read("netlify.toml");
  const section = (name: string) => new RegExp(`^\\[${name.replace(".", "\\.")}\\]\\n((?:(?!\\[).*\\n?)*)`, "m").exec(toml)?.[1] ?? "";
  it("builds with npm run build and publishes dist", () => {
    expect(section("build")).toMatch(/^\s*command = "npm run build"/m);
    expect(section("build")).toMatch(/^\s*publish = "dist"/m);
  });
  it("uses netlify/functions with esbuild and ships the agent files console chat reads", () => {
    const f = section("functions");
    expect(f).toMatch(/^\s*directory = "netlify\/functions"/m);
    expect(f).toMatch(/^\s*node_bundler = "esbuild"/m);
    expect(f).toMatch(/^\s*included_files = \[[^\]]*"\.claude\/agents\/\*\.md"[^\]]*"knowledge\/\*\*"[^\]]*\]/m);
  });
  it("has a dev block on port 8888 that targets Vite", () => {
    expect(section("dev")).toMatch(/^\s*port = 8888/m);
    expect(section("dev")).toMatch(/^\s*targetPort = 5173/m);
  });
  it("keeps rate limits out of netlify.toml (they live in function config, D3)", () => {
    expect(toml).not.toMatch(/rate_?limit/i);
  });
  it("wires the CSP step into the build", () => {
    const pkg = JSON.parse(read("package.json")) as { scripts: Record<string, string> };
    expect(pkg.scripts["build"]).toMatch(/build:app && npm run write-csp && npm run check:secrets/);
    expect(pkg.scripts["dev:netlify"]).toBe("netlify dev");
  });
});
