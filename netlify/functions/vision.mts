// POST /api/vision : one photo -> ingredient names (mode "bar") or a dish (mode "food"), read by Claude.
// Signed-in only (D8 #4), Free-plan rate-limit rule 1, daily token budget with a 70 % vision share.
// Privacy: the photo is held in memory for this request only. It is never written to Blobs or logs,
// and no request body, IP, token or email is logged (skill privacy-by-design).
import Anthropic from "@anthropic-ai/sdk";
import type { Config } from "@netlify/functions";
import { MAX_IMAGE_BASE64_CHARS, VisionRequest, VisionResponse } from "../../src/shared/contracts/vision";
import { ERROR_STATUS, errorBody, type ErrorCode } from "../../src/shared/contracts/errors";
import { authErrorResponse, requireUser, type GuardOptions } from "./_shared/auth";
import { modelForRoute } from "./_shared/models";
import {
  BudgetConfigError, readDailyBudget, recordVisionTokens, reserveVisionCall, visionBudgetStore, type CounterStore,
} from "./_shared/vision-budget";
import { ModelOutput, USER_INSTRUCTION, VISION_OUTPUT_SCHEMA, VISION_SYSTEM_PROMPT, toVisionResponse } from "./_shared/vision-prompt";

export const config: Config = {
  path: "/api/vision",
  method: ["POST"],
  // Free-plan rule 1 (D3, D8 #5). The only other rule is on /api/drinks/*.
  rateLimit: { windowLimit: 10, windowSize: 60, aggregateBy: ["ip", "domain"] },
};

/** Bounded output. Thinking tokens count toward this; effort "low" keeps them small. */
export const MAX_OUTPUT_TOKENS = 2_000;
const CLAUDE_TIMEOUT_MS = 25_000; // one retry at most, so the call ends before Netlify's 60 s limit
const BODY_OVERHEAD_CHARS = 1_000; // JSON wrapper around the base64 data

export type MessageLike = Pick<Anthropic.Message, "content" | "stop_reason" | "usage">;
export type VisionDeps = {
  env: Record<string, string | undefined>;
  auth: GuardOptions;
  store: () => CounterStore;
  now: () => Date;
  createMessage: (params: Anthropic.MessageCreateParamsNonStreaming) => Promise<MessageLike>;
};

const realDeps = (): VisionDeps => ({
  env: process.env,
  auth: {},
  store: visionBudgetStore,
  now: () => new Date(),
  createMessage: (params) => {
    const apiKey = process.env["ANTHROPIC_API_KEY"]?.trim();
    // baseURL is pinned on purpose: an ANTHROPIC_BASE_URL in the environment must never redirect the key.
    return new Anthropic({ apiKey: apiKey ?? "", baseURL: "https://api.anthropic.com", timeout: CLAUDE_TIMEOUT_MS, maxRetries: 1 }).messages.create(params);
  },
});

// ---------- responses ----------
const HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } as const;
const fail = (code: ErrorCode, message: string, retryAfterSec?: number): Response =>
  new Response(JSON.stringify(errorBody(code, message)), {
    status: ERROR_STATUS[code],
    headers: retryAfterSec ? { ...HEADERS, "retry-after": String(retryAfterSec) } : HEADERS,
  });

// ---------- request checks ----------
/** The first bytes must match the declared type (a mislabelled file is refused before it costs anything). */
export function matchesMediaType(mediaType: VisionRequest["image"]["mediaType"], base64: string): boolean {
  const head = Buffer.from(base64.slice(0, 24), "base64");
  if (mediaType === "image/jpeg") return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (mediaType === "image/png") return head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP";
}

function tokensOf(u: MessageLike["usage"]): number {
  const n = u.input_tokens + u.output_tokens + (u.cache_creation_input_tokens ?? 0) + Math.ceil((u.cache_read_input_tokens ?? 0) / 10);
  return Number.isFinite(n) && n > 0 ? Math.ceil(n) : 0;
}

/** Map a thrown Anthropic error to a contract response. Never shows upstream text, headers or keys. */
export function claudeFailure(err: unknown): Response {
  if (err instanceof Anthropic.APIConnectionTimeoutError || err instanceof Anthropic.APIUserAbortError) {
    return fail("upstream_timeout", "Reading the photo took too long. Please try again.");
  }
  if (err instanceof Anthropic.APIConnectionError) return fail("upstream_unavailable", "Photo reading isn't reachable right now. Please try again.");
  if (err instanceof Anthropic.APIError) {
    const s = err.status ?? 0;
    if (s === 429 || s === 529 || s >= 500) return fail("upstream_busy", "Photo reading is busy. Please try again in a moment.", 30);
    if (s === 400 || s === 413 || s === 422) return fail("photo_unreadable", "We couldn't read that photo. Try another one.");
  }
  return fail("upstream_unavailable", "Photo reading isn't reachable right now. Please try again.");
}

function parseModelOutput(text: string): ModelOutput | null {
  try {
    const o = ModelOutput.safeParse(JSON.parse(text));
    return o.success ? o.data : null;
  } catch {
    return null;
  }
}

// ---------- handler ----------
export function createHandler(overrides: Partial<VisionDeps> = {}) {
  return async (req: Request): Promise<Response> => {
    const d = { ...realDeps(), ...overrides };

    // 1. Guard first: nothing else (body, Blobs, Claude) happens before the token and role are checked.
    let sub: string;
    try {
      sub = (await requireUser(req, d.auth)).sub;
    } catch (e) {
      return authErrorResponse(e);
    }

    if (req.method !== "POST") return fail("method_not_allowed", "Use POST.");

    // 2. Configuration: fail closed with a 503 before reading the photo.
    if (!d.env["ANTHROPIC_API_KEY"]?.trim()) {
      console.error("vision: ANTHROPIC_API_KEY not set");
      return fail("budget_not_configured", "Photo reading isn't set up yet.", 600);
    }
    let limit: number;
    try {
      limit = readDailyBudget(d.env);
    } catch (e) {
      if (e instanceof BudgetConfigError) console.error("vision: DAILY_TOKEN_BUDGET missing or invalid");
      return fail("budget_not_configured", "Photo reading isn't set up yet.", 600);
    }

    // 3. Body: type, size, shape, magic bytes.
    if (!(req.headers.get("content-type") ?? "").toLowerCase().startsWith("application/json")) {
      return fail("unsupported_media_type", "Send JSON.");
    }
    const maxChars = MAX_IMAGE_BASE64_CHARS + BODY_OVERHEAD_CHARS;
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > maxChars) return fail("payload_too_large", "That photo is too large. Try a smaller one.");
    let text: string;
    try {
      text = await req.text();
    } catch {
      return fail("bad_request", "That request wasn't valid.");
    }
    if (text.length > maxChars) return fail("payload_too_large", "That photo is too large. Try a smaller one.");
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return fail("bad_request", "That request wasn't valid.");
    }
    const parsed = VisionRequest.safeParse(json);
    if (!parsed.success) {
      const tooBig = parsed.error.issues.some((i) => i.code === "too_big" && i.path.join(".") === "image.data");
      return tooBig ? fail("payload_too_large", "That photo is too large. Try a smaller one.") : fail("bad_request", "That photo or mode isn't valid.");
    }
    const { mode, image } = parsed.data;
    if (!matchesMediaType(image.mediaType, image.data)) return fail("unsupported_media_type", "That file isn't the kind of image it says it is.");

    // 4. Budget: total, vision share, this user's daily calls. A store failure is a closed door, not an open one.
    const store = d.store();
    const now = d.now();
    try {
      const gate = await reserveVisionCall(store, sub, now, limit);
      if (!gate.ok) {
        return fail("budget_exceeded", gate.reason === "user_calls" ? "You've used today's photo reads. Try again tomorrow." : "Today's photo reading is used up. Try again tomorrow.", gate.retryAfterSec);
      }
    } catch {
      console.error("vision: budget store unavailable");
      return fail("budget_not_configured", "Photo reading isn't set up yet.", 60);
    }

    // 5. Claude. Instructions stay in the system prompt; the image and a one-line mode go in the user turn.
    let message: MessageLike;
    try {
      message = await d.createMessage({
        model: modelForRoute("vision").id,
        max_tokens: MAX_OUTPUT_TOKENS,
        output_config: { effort: "low", format: { type: "json_schema", schema: VISION_OUTPUT_SCHEMA as unknown as Record<string, unknown> } },
        system: [{ type: "text", text: VISION_SYSTEM_PROMPT, cache_control: { type: "ephemeral" } }],
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: image.mediaType, data: image.data } },
            { type: "text", text: USER_INSTRUCTION[mode] },
          ],
        }],
      });
    } catch (e) {
      console.error(`vision: claude ${e instanceof Anthropic.APIError ? `status=${e.status ?? "none"}` : e instanceof Error ? e.constructor.name : "error"}`);
      return claudeFailure(e);
    }

    // 6. Record what it cost, whatever the answer was.
    try {
      await recordVisionTokens(store, d.now(), tokensOf(message.usage));
    } catch {
      console.error("vision: could not record usage");
    }

    // 7. Stop reason first, then the structured answer.
    if (message.stop_reason === "refusal") return fail("refusal", "Claude can't read that photo. Try a different one.");
    if (message.stop_reason === "max_tokens") return fail("max_tokens", "That photo was too busy to read. Try a closer shot.");
    if (message.stop_reason !== "end_turn" && message.stop_reason !== "stop_sequence") return fail("upstream_unavailable", "Photo reading isn't reachable right now. Please try again.");

    const textBlock = message.content.find((b): b is Anthropic.TextBlock => b.type === "text");
    const out = parseModelOutput(textBlock?.text ?? "");
    if (!out) {
      console.error("vision: unexpected model output shape");
      return fail("upstream_unavailable", "Photo reading isn't reachable right now. Please try again.");
    }
    if (!out.readable) return fail("photo_unreadable", "We couldn't make out anything in that photo. Try better light or a closer shot.");

    const body = toVisionResponse(out, mode);
    const checked = VisionResponse.safeParse(body);
    if (!checked.success) {
      console.error("vision: response failed the contract");
      return fail("upstream_unavailable", "Photo reading isn't reachable right now. Please try again.");
    }
    return new Response(JSON.stringify(checked.data), { status: 200, headers: HEADERS });
  };
}

export default createHandler();
