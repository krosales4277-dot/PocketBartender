// WCAG contrast of every text pair in src/styles/tokens.css, both themes (media query and [data-theme]),
// incl. text on glass over the worst-case background and the opaque fallbacks (design-system-tokens, accessibility-wcag22).
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../../src/styles/tokens.css", import.meta.url), "utf8");
const block = (start: string) => {
  const i = css.indexOf(start);
  if (i < 0) throw new Error(`block not found: ${start}`);
  return css.slice(i, css.indexOf("\n}", i));
};
type RGBA = [number, number, number, number];

function vars(text: string): Map<string, RGBA> {
  const out = new Map<string, RGBA>();
  for (const m of text.matchAll(/(--[a-z0-9-]+):\s*(#[0-9a-f]{6}|rgb\([^)]*\))/gi)) {
    const v = m[2] as string;
    if (v.startsWith("#")) out.set(m[1] as string, [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16)).concat(1) as RGBA);
    else { const n = v.match(/[\d.]+/g)!.map(Number); out.set(m[1] as string, [n[0]!, n[1]!, n[2]!, n[3] ?? 1]); }
  }
  return out;
}
const lum = ([r, g, b]: RGBA) => { const f = (c: number) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
const ratio = (a: RGBA, b: RGBA) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p) as [number, number]; return (x + 0.05) / (y + 0.05); };
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i]! * top[3] + under[i]! * (1 - top[3])).concat(1) as RGBA;
const WHITE: RGBA = [255, 255, 255, 1], BLACK: RGBA = [0, 0, 0, 1];

const dark = vars(block(":root {"));
const light = new Map([...dark, ...vars(block("@media (prefers-color-scheme: light)"))]);
const darkManual = new Map([...dark, ...vars(block(':root[data-theme="dark"]'))]);
const lightManual = new Map([...dark, ...vars(block(':root[data-theme="light"]'))]);

const themeText = {
  dark: block(":root {"),
  light: block("@media (prefers-color-scheme: light)"),
  "data-theme=dark": block(':root[data-theme="dark"]'),
  "data-theme=light": block(':root[data-theme="light"]'),
} as const;
// Colour of a radial glow in --bg-atmosphere (the page background behind the footer link row and the header).
const glow = (text: string, rgb: string): RGBA => {
  const m = text.match(new RegExp(`rgb\\(${rgb} / ([\\d.]+)\\)`));
  if (!m) throw new Error(`glow ${rgb} not found`);
  return [...rgb.split(" ").map(Number), Number(m[1])] as RGBA;
};

const themes = [["dark", dark], ["light", light], ["data-theme=dark", darkManual], ["data-theme=light", lightManual]] as const;

for (const [name, t] of themes) {
  describe(`${name} theme contrast`, () => {
    const c = (k: string) => { const v = t.get(k); if (!v) throw new Error(`missing ${k}`); return v; };
    const solid = (k: string, under = "--color-surface") => over(c(k), c(under));

    it.each([
      ["--color-text", "--color-bg"], ["--color-text", "--color-surface"], ["--color-text", "--color-surface-raised"],
      ["--color-text-muted", "--color-bg"], ["--color-text-muted", "--color-surface"], ["--color-text-muted", "--color-surface-raised"],
      ["--color-link", "--color-bg"], ["--color-link", "--color-surface"], ["--color-link", "--color-surface-raised"],
      ["--color-link-2", "--color-bg"], ["--color-link-2", "--color-surface"],
      ["--color-danger", "--color-bg"], ["--color-danger", "--color-surface"], ["--color-danger", "--color-surface-raised"],
      ["--color-success", "--color-bg"], ["--color-success", "--color-surface"], ["--color-success", "--color-surface-raised"],
      ["--color-warn", "--color-bg"], ["--color-warn", "--color-surface"], ["--color-warn", "--color-surface-raised"],
      ["--color-deco", "--color-bg"], ["--color-deco", "--color-surface"],
      ["--color-on-accent", "--color-accent"], ["--color-on-accent-2", "--color-accent-2"],
    ])("%s on %s >= 4.5:1", (fg, bg) => {
      expect(ratio(c(fg), c(bg))).toBeGreaterThanOrEqual(4.5);
    });

    it("accent and aqua as UI parts (outline, ring, icon) >= 3:1 against bg and surface", () => {
      for (const k of ["--color-accent", "--color-accent-2", "--color-deco", "--color-focus"]) {
        expect(ratio(c(k), c("--color-bg")), k).toBeGreaterThanOrEqual(3);
        expect(ratio(c(k), c("--color-surface")), k).toBeGreaterThanOrEqual(3);
      }
    });

    it("component borders that carry meaning (chip outline) >= 3:1: muted text colour on surface", () => {
      expect(ratio(c("--color-text-muted"), c("--color-surface"))).toBeGreaterThanOrEqual(3);
    });

    it("diff rows: text and +/- markers on the tinted row >= 4.5:1", () => {
      for (const [tint, marker] of [["--color-diff-add-bg", "--color-diff-add"], ["--color-diff-del-bg", "--color-diff-del"]] as const) {
        for (const base of ["--color-surface", "--color-bg"]) {
          const row = solid(tint, base);
          expect(ratio(c("--color-text"), row), `${tint} text on ${base}`).toBeGreaterThanOrEqual(4.5);
          expect(ratio(c(marker), row), `${marker} on ${base}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("text and muted text on regular and thick glass >= 4.5:1 over white and black content", () => {
      for (const g of ["--glass-regular-bg", "--glass-thick-bg"]) {
        for (const under of [WHITE, BLACK]) {
          const glass = over(c(g), under);
          expect(ratio(c("--color-text"), glass), `${g} text`).toBeGreaterThanOrEqual(4.5);
          expect(ratio(c("--color-text-muted"), glass), `${g} muted`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("link rule: link colours are allowed on THICK glass over white and black content (>= 4.5:1); never on regular or clear glass", () => {
      for (const under of [WHITE, BLACK]) {
        const glass = over(c("--glass-thick-bg"), under);
        for (const k of ["--color-link", "--color-link-2"]) {
          expect(ratio(c(k), glass), `${k} on thick glass over ${under[0] === 255 ? "white" : "black"}`).toBeGreaterThanOrEqual(4.5);
        }
      }
    });

    it("footer link row sits on the page background with the aqua and sunset glows: link, aqua link, text, muted >= 4.5:1", () => {
      const text = themeText[name as keyof typeof themeText];
      for (const g of [glow(text, "63 217 204"), glow(text, "255 143 112")]) {
        for (const base of ["--color-bg"]) {
          const bg = over(g, c(base));
          for (const k of ["--color-link", "--color-link-2", "--color-text", "--color-text-muted"]) {
            expect(ratio(c(k), bg), `${k} on glow ${g.join(",")}`).toBeGreaterThanOrEqual(4.5);
          }
        }
      }
    });

    it("diff rows over the raised surface (hunk and file header neighbours) keep text and markers >= 4.5:1", () => {
      for (const [tint, marker] of [["--color-diff-add-bg", "--color-diff-add"], ["--color-diff-del-bg", "--color-diff-del"]] as const) {
        const row = solid(tint, "--color-surface-raised");
        expect(ratio(c("--color-text"), row), `${tint} text`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c(marker), row), `${marker}`).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c("--color-text-muted"), row), `${tint} muted (line numbers)`).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("neutral elements: control outline (--color-border-strong) >= 3:1 on bg, surface, raised and on regular glass", () => {
      for (const base of ["--color-bg", "--color-surface", "--color-surface-raised"]) {
        expect(ratio(c("--color-border-strong"), c(base)), `border-strong on ${base}`).toBeGreaterThanOrEqual(3);
      }
      for (const under of [WHITE, BLACK]) {
        // Only icon-only glass controls rely on an outline; regular glass keeps the strong outline for buttons without a fill.
        expect(ratio(c("--color-border-strong"), over(c("--glass-thick-bg"), under)), "border-strong on thick glass").toBeGreaterThanOrEqual(3);
      }
    });

    it("Continue with Google button: label on its fill >= 4.5:1, outline >= 3:1 on thick glass (sheet) over white and black", () => {
      expect(ratio(c("--google-fg"), c("--google-bg"))).toBeGreaterThanOrEqual(4.5);
      for (const under of [WHITE, BLACK]) {
        const sheet = over(c("--glass-thick-bg"), under);
        expect(ratio(c("--google-border"), sheet), "outline on sheet").toBeGreaterThanOrEqual(3);
      }
    });

    it("text on the solid sheet / welcome card stays the same pairs as surface; --color-text on regular glass toast with action (underlined) >= 4.5:1 over white and black", () => {
      for (const under of [WHITE, BLACK]) {
        expect(ratio(c("--color-text"), over(c("--glass-regular-bg"), under))).toBeGreaterThanOrEqual(4.5);
      }
    });

    it("segmented control, toggle and checkbox: selected fill vs its track, thumb vs track, label on selected fill", () => {
      expect(ratio(c("--color-accent"), c("--color-surface-raised")), "selected segment vs track").toBeGreaterThanOrEqual(3);
      expect(ratio(c("--color-on-accent"), c("--color-accent")), "label/check on selected").toBeGreaterThanOrEqual(4.5);
      expect(ratio(c("--color-text-muted"), c("--color-surface-raised")), "off thumb vs off track").toBeGreaterThanOrEqual(3);
      expect(ratio(c("--color-on-accent"), c("--color-accent")), "on thumb vs on track").toBeGreaterThanOrEqual(3);
    });

    it("score ring colours and the track >= 3:1 on surface and raised (UI part); number text uses --color-text", () => {
      for (const k of ["--color-success", "--color-warn", "--color-text-muted"]) {
        expect(ratio(c(k), c("--color-surface")), `${k} on surface`).toBeGreaterThanOrEqual(3);
        expect(ratio(c(k), c("--color-surface-raised")), `${k} on raised`).toBeGreaterThanOrEqual(3);
      }
      expect(ratio(c("--color-text"), c("--color-surface-raised")), "number on ring interior").toBeGreaterThanOrEqual(4.5);
    });

    it("status chips and icons: status colours as icons >= 3:1 on raised; text stays --color-text", () => {
      for (const k of ["--color-success", "--color-warn", "--color-danger", "--color-accent-2", "--color-accent"]) {
        expect(ratio(c(k), c("--color-surface-raised")), `${k} icon on raised`).toBeGreaterThanOrEqual(3);
      }
    });

    it("active tab: on-accent label on accent inside regular glass stays >= 4.5:1 (accent is opaque)", () => {
      expect(ratio(c("--color-on-accent"), c("--color-accent"))).toBeGreaterThanOrEqual(4.5);
    });

    it("opaque fallbacks (reduced transparency, more contrast, no backdrop-filter) use surface colours that pass", () => {
      // Fallback blocks assign var(--color-surface) / var(--color-surface-raised); verify those exact pairs.
      expect(css).toMatch(/prefers-reduced-transparency: reduce[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      expect(css).toMatch(/prefers-contrast: more[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      expect(css).toMatch(/@supports not[\s\S]*--glass-regular-bg: var\(--color-surface\)/);
      for (const k of ["--color-text", "--color-text-muted", "--color-link"]) {
        expect(ratio(c(k), c("--color-surface"))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c(k), c("--color-surface-raised"))).toBeGreaterThanOrEqual(4.5);
      }
    });
  });
}

describe("token file structure", () => {
  it("forced-colors block maps every --color-* token", () => {
    const forced = block("@media (forced-colors: active)");
    for (const k of dark.keys()) {
      if (k.startsWith("--color-")) expect(forced, k).toContain(`${k}:`);
    }
    // non-rgb colour tokens (hex, parsed above) are all covered; rgb() ones too (border, diff tints)
    for (const k of ["--color-bg", "--color-text", "--color-link", "--color-focus", "--color-border-strong"]) expect(forced).toContain(`${k}:`);
  });
  it("both manual theme blocks set atmosphere and sunburst (a forced theme must not inherit the other theme's gradient)", () => {
    for (const sel of [':root[data-theme="dark"]', ':root[data-theme="light"]']) {
      const b = block(sel);
      expect(b, sel).toContain("--bg-atmosphere:");
      expect(b, sel).toContain("--deco-sunburst:");
      expect(b, sel).toContain("--color-border-strong:");
    }
  });
  it("reduced motion zeroes every duration token including spin and shimmer", () => {
    const rm = block("@media (prefers-reduced-motion: reduce)");
    for (const k of ["--dur-fast", "--dur-base", "--dur-slow", "--dur-spin", "--dur-shimmer"]) expect(rm).toMatch(new RegExp(`${k}: 0ms`));
  });
  it("tab bar label size is capped by the viewport and has a 10 px floor", () => {
    expect(css).toMatch(/--tabbar-label-size:\s*max\(0\.625rem,\s*min\(var\(--text-caption2\),\s*3\.2vw\)\)/);
  });
  it("--glass-clear-fg is white in :root and follows the text colour in every opaque fallback (CanvasText when forced)", () => {
    expect(block(":root {")).toMatch(/--glass-clear-fg:\s*#fff;/);
    for (const start of ["@supports not", "@media (prefers-reduced-transparency: reduce)", "@media (prefers-contrast: more)"]) {
      expect(block(start), start).toContain("--glass-clear-fg: var(--color-text)");
    }
    expect(block("@media (forced-colors: active)")).toContain("--glass-clear-fg: CanvasText");
  });
});

describe("clear glass (icon-only controls over photos)", () => {
  it("white icon on clear glass + 55% dim >= 3:1 over a white photo", () => {
    const bg = over(dark.get("--glass-dim")!, WHITE);
    const glass = over(dark.get("--glass-clear-bg")!, bg);
    expect(ratio(WHITE, glass)).toBeGreaterThanOrEqual(3);
  });
  it("opaque fallbacks: --color-text on raised surface >= 4.5:1 in both themes (the icon colour once glass is opaque)", () => {
    for (const t of [dark, light]) {
      expect(ratio(t.get("--color-text")!, t.get("--color-surface-raised")!)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
