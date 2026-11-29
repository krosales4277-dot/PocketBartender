// Model allow-list (netlify/functions/_shared/models.ts): the only place model IDs live (ADR 0002 §7 check 4).
// D8 follow-up: an unknown alias is refused, never silently replaced.
import { describe, expect, it } from "vitest";
import { isAllowedModelId, modelForRoute, resolveModel, type ResolvedModel } from "../../netlify/functions/_shared/models";
import { MODEL_ID_PATTERN } from "../../src/shared/contracts/console";

const idOf = (m: ResolvedModel) => (m.ok ? m.id : null);

describe("models allow-list", () => {
  it("maps every frontmatter alias to its current API model", () => {
    expect(idOf(resolveModel("opus"))).toBe("claude-opus-5-5");
    expect(idOf(resolveModel("sonnet"))).toBe("claude-sonnet-5-5");
    expect(idOf(resolveModel("haiku"))).toBe("claude-haiku-5-5");
    expect(idOf(resolveModel("fable"))).toBe("claude-fable-5-2");
    expect(resolveModel("inherit")).toMatchObject({ ok: true, alias: "opus" });
    expect(resolveModel(undefined)).toMatchObject({ ok: true, alias: "opus" });
    expect(resolveModel("")).toMatchObject({ ok: true, alias: "opus" });
    expect(resolveModel(" Sonnet ")).toMatchObject({ ok: true, alias: "sonnet" });
  });

  it("accepts full IDs only when they are on the allow-list and refuses everything else", () => {
    expect(resolveModel("claude-sonnet-5-5")).toMatchObject({ ok: true, alias: "sonnet" });
    for (const v of ["claude-opus-4-1", "claude-mythos-5-2", "gpt-9", "../../etc", "opus;haiku"]) {
      expect(resolveModel(v), v).toEqual({ ok: false });
    }
    expect(isAllowedModelId("claude-fable-5-2")).toBe(true);
    expect(isAllowedModelId("claude-mythos-5-2")).toBe(false);
  });

  it("labels are display text, never model IDs", () => {
    for (const a of ["opus", "sonnet", "haiku", "fable"]) {
      const m = resolveModel(a);
      expect(m.ok && MODEL_ID_PATTERN.test(m.label)).toBe(false);
    }
  });

  it("gives /api/vision a fixed server-side model with an id", () => {
    expect(modelForRoute("vision").id).toBe("claude-opus-5-5");
  });
});
