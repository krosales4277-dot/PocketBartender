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
  it("pins img-src, referrer policy, HSTS, COOP and nosniff", () => {
    expect(directives.get("img-src")).toEqual(["'self'", "data:", "blob:", "https://www.thecocktaildb.com"]);
    expect(headers).toMatch(/^\s+Referrer-Policy: strict-origin-when-cross-origin$/m);
    expect(headers).toMatch(/^\s+Strict-Transport-Security: max-age=\d{7,}/m);
    expect(headers).toMatch(/^\s+Cross-Origin-Opener-Policy: same-origin$/m);
    expect(headers).toMatch(/^\s+X-Content-Type-Options: nosniff$/m);
    expect(directives.get("frame-ancestors")).toEqual(["'none'"]);
  });
  it("has exactly one CSP line and marks /console/* noindex", () => {
    expect(headers.match(/^\s*Content-Security-Policy:/gim)).toHaveLength(1);
    expect(headers).toMatch(/^\/console\/\*\n\s+X-Robots-Tag: noindex$/m);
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
  it("rewrites the console, results, drink, content and auth routes", () => {
    for (const from of ["/console", "/console/*", "/results", "/drink/*", "/favourites", "/how-it-works", "/resources", "/auth/callback", "/auth/confirm", "/auth/reset"]) {
      expect(redirects).toMatch(new RegExp(`^${from.replace(/[*/]/g, "\\$&")}\\s+/index\\.html\\s+200$`, "m"));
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
  it("uses netlify/functions with esbuild and ships exactly the agent files console chat reads", () => {
    const f = section("functions");
    expect(f).toMatch(/^\s*directory = "netlify\/functions"/m);
    expect(f).toMatch(/^\s*node_bundler = "esbuild"/m);
    const list = /included_files = \[([^\]]*)\]/.exec(f)?.[1] ?? "";
    const items = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(items).toEqual([
      ".claude/agents/*.md", ".claude/skills/*/SKILL.md", "knowledge/*/docs/**", "knowledge/*/examples/**", "!knowledge/**/node_modules/**", "!**/.env*",
    ]);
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
    const steps = (pkg.scripts["build"] ?? "").split(" && ");
    expect(steps).toEqual([
      "npm run check", "npm run check:keys", "npm run build:app", "npm run check:model-ids",
      "npm run write-csp", "npm run check:secrets", "npm run check:tree-clean",
    ]);
    // Sandboxed tests (ADR 0002 section 8): `npm test` is the runner, and `check` runs it plus the guard tests.
    expect(pkg.scripts["test"]).toBe("node scripts/run-tests-sandboxed.mjs");
    expect(pkg.scripts["test:guards"]).toBe("vitest run --config vitest.guards.config.ts");
    expect((pkg.scripts["check"] ?? "").split(" && ")).toEqual([
      "npm run lint", "npm run typecheck", "npm run test", "npm run test:guards",
    ]);
    expect(pkg.scripts["typecheck"]).toMatch(/tsconfig\.functions\.json/);
    expect(pkg.scripts["test:sql"]).toBe("node tests/sql/prove-rls.ts");
    expect(pkg.scripts["dev:netlify"]).toBe("netlify dev");
  });
});
