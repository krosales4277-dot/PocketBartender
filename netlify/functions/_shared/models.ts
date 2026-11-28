// Server-side model allow-list. THE ONLY PLACE in the codebase where Claude model IDs appear.
// Source: knowledge/agent-console-engineer/docs/claude-models.md (platform.claude.com models overview,
// read 2026-11-28) and the claude-api-in-functions skill. Changing a route's model is the lead's call.
//
// The browser never picks a model: it names an agent, and the server maps that agent's frontmatter
// `model` alias through this table. Unknown or missing aliases fall back to the safe default.

export const MODEL_ALIASES = ["opus", "sonnet", "haiku", "fable"] as const;
export type ModelAlias = (typeof MODEL_ALIASES)[number];

type ModelInfo = { readonly id: string; readonly label: string };

const MODELS: Readonly<Record<ModelAlias, ModelInfo>> = Object.freeze({
  opus: { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  sonnet: { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  haiku: { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  fable: { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
});

/** Default when the frontmatter says `inherit`, nothing, or something we don't know. */
export const DEFAULT_MODEL_ALIAS: ModelAlias = "opus";

export type ResolvedModel = {
  /** Normalised alias (`opus`, `sonnet`, …); safe to show in the browser. */
  alias: ModelAlias;
  /** API model ID; server-side use (also fine to show, it is not a secret). */
  id: string;
  /** Human label for the console UI. */
  label: string;
  /** True when the input was unknown and we used the default (log this, don't fail). */
  fellBack: boolean;
};

function isAlias(v: string): v is ModelAlias {
  return (MODEL_ALIASES as readonly string[]).includes(v);
}

/**
 * Map an agent's frontmatter `model` value to an allow-listed model.
 * - `opus` | `sonnet` | `haiku` | `fable` → that model
 * - `inherit`, empty or missing → default (opus), not a fallback
 * - a full ID that is in this allow-list (e.g. `claude-sonnet-5-5`) → that model
 * - anything else → default, `fellBack: true`
 */
export function resolveModel(value: string | undefined | null): ResolvedModel {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "" || v === "inherit") return build(DEFAULT_MODEL_ALIAS, false);
  if (isAlias(v)) return build(v, false);
  const byId = MODEL_ALIASES.find((a) => MODELS[a].id === v);
  if (byId) return build(byId, false);
  return build(DEFAULT_MODEL_ALIAS, true);
}

function build(alias: ModelAlias, fellBack: boolean): ResolvedModel {
  const m = MODELS[alias];
  return { alias, id: m.id, label: m.label, fellBack };
}

/** True only for IDs in this allow-list. Use before sending any model ID to the API. */
export function isAllowedModelId(id: string): boolean {
  return MODEL_ALIASES.some((a) => MODELS[a].id === id);
}

/**
 * Fixed models for non-agent routes, so other functions never hard-code an ID.
 * `vision`: Opus 5.5 until the labelled-photo eval says a cheaper model is good enough (decisions.md, "Still open").
 */
export const ROUTE_MODELS: Readonly<Record<"vision", ModelAlias>> = Object.freeze({ vision: "opus" });

export function modelForRoute(route: keyof typeof ROUTE_MODELS): ResolvedModel {
  return build(ROUTE_MODELS[route], false);
}
