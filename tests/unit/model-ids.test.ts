// scripts/check-model-ids.mjs (ADR 0002 section 7, check 4): model IDs live only in netlify/functions/_shared/models.ts.
import { describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { findModelIds } from "../../scripts/check-model-ids.mjs";

const script = new URL("../../scripts/check-model-ids.mjs", import.meta.url).pathname;
const ID = "claude-" + "sonnet-5-5";
const make = (files: Record<string, string>) => {
  const root = mkdtempSync(join(tmpdir(), "models-"));
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  return root;
};

describe("check-model-ids", () => {
  it("allows the IDs in models.ts only", () => {
    const root = make({ "netlify/functions/_shared/models.ts": `id: "${ID}"`, "src/a.ts": "const a = 1;" });
    expect(findModelIds(root).hits).toEqual([]);
    expect(spawnSync(process.execPath, [script, root]).status).toBe(0);
  });
  it.each(["src/a.ts", "netlify/functions/chat.mts", "public/x.json", "dist/assets/app.js"])("fails when %s has a model ID", (f) => {
    const root = make({ "netlify/functions/_shared/models.ts": ID, [f]: `m("${ID}")` });
    expect(findModelIds(root).hits).toEqual([f]);
    expect(spawnSync(process.execPath, [script, root]).status).toBe(1);
  });
  it("does not flag the word claude on its own", () => {
    expect(findModelIds(make({ "src/a.ts": "// ask claude-code, see claude-api" })).hits).toEqual([]);
  });
});
