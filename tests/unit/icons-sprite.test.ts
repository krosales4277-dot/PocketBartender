import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// The sprite is loaded by the browser as an external SVG (<use href="sprite.svg#icon-x">). If it is not
// well-formed XML (for example "--" inside an XML comment), every icon silently disappears.
const sprite = readFileSync("src/assets/icons.svg", "utf8");

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? sourceFiles(p) : /\.ts$/.test(f) ? [p] : [];
  });
}

describe("icon sprite", () => {
  it("has no double hyphen inside any XML comment", () => {
    for (const [, body] of sprite.matchAll(/<!--([\s\S]*?)-->/g)) expect(body).not.toContain("--");
  });
  it("is well-formed: balanced symbols, one root svg", () => {
    const markup = sprite.replace(/<!--[\s\S]*?-->/g, "");
    expect(markup.trimStart().startsWith("<svg")).toBe(true);
    expect((markup.match(/<symbol\b/g) ?? []).length).toBe((markup.match(/<\/symbol>/g) ?? []).length);
    expect((markup.match(/<svg\b/g) ?? []).length).toBe(1);
  });
  it("defines every icon the app asks for", () => {
    const ids = new Set([...sprite.matchAll(/<symbol id="icon-([a-z-]+)"/g)].map((m) => m[1]));
    const used = new Set<string>();
    for (const f of sourceFiles("src")) {
      for (const m of readFileSync(f, "utf8").matchAll(/svgIcon\("([a-z-]+)"/g)) used.add(m[1]!);
      for (const m of readFileSync(f, "utf8").matchAll(/:\s*"([a-z-]+)"/g)) if (ids.has(m[1]!)) used.add(m[1]!);
    }
    for (const name of used) expect(ids.has(name), `missing icon-${name}`).toBe(true);
  });
});
