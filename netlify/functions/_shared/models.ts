// Server-side model allow-list. THE ONLY PLACE in the codebase where Claude model IDs appear
// (ADR 0002 §7 check 4). Source: knowledge/agent-console-engineer/docs/claude-models.md and the
// claude-api-in-functions skill. Changing a route's model is the lead's call.
//
// The browser never picks a model: it names an agent, and the server maps that agent's frontmatter
// `model` value through this table. D8 follow-up: an unknown alias is REFUSED, never silently replaced.
import { MODEL_ALIASES, type ModelAlias } from "../../../src/shared/contracts/console";

export { MODEL_ALIASES, type ModelAlias };

type ModelInfo = { readonly id: string; readonly label: string };

const MODELS: Readonly<Record<ModelAlias, ModelInfo>> = Object.freeze({
  opus: { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  sonnet: { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  haiku: { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  fable: { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
});

/** `inherit` and a missing `model` mean the default. This is not a fallback for unknown values. */
export const DEFAULT_MODEL_ALIAS: ModelAlias = "opus";

export type AllowedModel = {
  ok: true;
  /** Normalised alias (`opus`, `sonnet`, …); safe to show in the browser. */
  alias: ModelAlias;
  /** API model ID: server-side only (never in a response body; see MODEL_ID_PATTERN in the contract). */
  id: string;
  /** Display label for the console UI, e.g. "Claude Opus 5.5". */
  label: string;
};
export type RefusedModel = { ok: false };
export type ResolvedModel = AllowedModel | RefusedModel;

function isAlias(v: string): v is ModelAlias {
  return (MODEL_ALIASES as readonly string[]).includes(v);
}

/**
 * Map an agent's frontmatter `model` value.
 * - `opus` | `sonnet` | `haiku` | `fable` → that model
 * - `inherit`, empty or missing → opus
 * - a full ID that is in this allow-list (e.g. the Sonnet 5.5 ID) → that model
 * - anything else → refused (`ok: false`); the agent is not offered for chat
 */
export function resolveModel(value: string | undefined | null): ResolvedModel {
  const v = (value ?? "").trim().toLowerCase();
  if (v === "" || v === "inherit") return build(DEFAULT_MODEL_ALIAS);
  if (isAlias(v)) return build(v);
  const byId = MODEL_ALIASES.find((a) => MODELS[a].id === v);
  if (byId) return build(byId);
  return { ok: false };
}

function build(alias: ModelAlias): AllowedModel {
  const m = MODELS[alias];
  return { ok: true, alias, id: m.id, label: m.label };
}

/** True only for request model IDs in this allow-list. Check before sending any model ID to the API. */
export function isAllowedModelId(id: string): boolean {
  return MODEL_ALIASES.some((a) => MODELS[a].id === id);
}

/**
 * Fixed models for non-agent routes, so other functions never hard-code an ID.
 * `vision`: Opus 5.5 until the labelled-photo eval says a cheaper model is good enough (decisions.md, "Still open").
 */
export const ROUTE_MODELS: Readonly<Record<"vision", ModelAlias>> = Object.freeze({ vision: "opus" });

export function modelForRoute(route: keyof typeof ROUTE_MODELS): AllowedModel {
  return build(ROUTE_MODELS[route]);
}
