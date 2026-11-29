// Contract tests: shapes accept good data and reject bad data, and the registries obey the
// decisions (D3, D7, D8). ADR: docs/adr/0002-full-app.md.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dayOf } from "../../src/shared/contracts/common";
import {
  AUTH_ERROR_CODES, ApiError, ERROR_CODES, ERROR_STATUS, RETRY_AFTER_CODES, errorBody, readApiError,
} from "../../src/shared/contracts/errors";
import {
  CandidatesQuery, CandidatesResponse, LookupQuery, LookupResponse, PicksResponse, Recipe,
  candidatesQueryFrom, candidatesSearch, normaliseIngredients, tagsFrom, toDrinkRecord,
} from "../../src/shared/contracts/drinks";
import { MAX_IMAGE_BASE64_CHARS, VisionRequest, VisionResponse } from "../../src/shared/contracts/vision";
import {
  AgentsResponse, ChatRequest, DecisionRequest, DecisionResponse, MAX_CHAT_HISTORY_BYTES, MAX_CHAT_MESSAGE_BYTES,
  ProposalFile, ProposalResponse, parseChatRequest, parseSseFrame, sseFrame, type ChatEvent,
} from "../../src/shared/contracts/console";
import { ENDPOINTS, GUARD_NAMES, guardedFunctions, guardsFor, rateLimitedFunctions } from "../../src/shared/contracts/endpoints";
import { APP_ROUTES, expectedRedirectLines, parseRedirects } from "../../src/shared/contracts/routes";
import { BLOB_STORES, VISION_BUDGET_SHARE, blobKeys } from "../../src/shared/contracts/blobs";
import { WRITE_MUST_ALLOW, WRITE_MUST_DENY } from "../../src/shared/contracts/allowlist-vectors";

const margarita = {
  id: "11007", name: "Margarita", category: "Ordinary Drink", alcoholic: "Alcoholic",
  iba: "Contemporary Classics", glass: "Cocktail glass", instructions: "Shake with ice.",
  image: "https://www.thecocktaildb.com/images/media/drink/5noda61589575158.jpg/medium",
  ingredients: [{ name: "Tequila", measure: "1 1/2 oz" }, { name: "Salt", measure: null }],
  source: "https://www.thecocktaildb.com/drink/11007",
};

describe("errors", () => {
  it("builds and reads the one error shape", () => {
    const body = errorBody("not_found", "No drink with that id.");
    expect(ApiError.parse(body)).toEqual(body);
    expect(readApiError(body)).toEqual({ code: "not_found", message: "No drink with that id." });
    expect(readApiError({ drinks: [] })).toBeNull();
  });
  it("accepts an unknown future code so old clients degrade gracefully", () => {
    expect(readApiError({ error: { code: "new_thing", message: "x" } })?.code).toBe("new_thing");
    expect(readApiError({ error: { code: "Bad Code", message: "x" } })).toBeNull();
  });
  it("maps every known code to a 4xx/5xx status, including the auth codes", () => {
    for (const c of ERROR_CODES) expect(ERROR_STATUS[c]).toBeGreaterThanOrEqual(400);
    expect(ERROR_STATUS.reauth_required).toBe(401);
    expect(ERROR_STATUS.forbidden).toBe(403);
    expect(ERROR_STATUS.auth_unavailable).toBe(503);
  });
  it("has the final Wave 2 codes with their statuses", () => {
    expect({
      auth_not_configured: ERROR_STATUS.auth_not_configured, budget_exceeded: ERROR_STATUS.budget_exceeded,
      budget_not_configured: ERROR_STATUS.budget_not_configured, upstream_busy: ERROR_STATUS.upstream_busy,
      refusal: ERROR_STATUS.refusal, max_tokens: ERROR_STATUS.max_tokens, context_full: ERROR_STATUS.context_full,
      history_too_long: ERROR_STATUS.history_too_long, approve_in_progress: ERROR_STATUS.approve_in_progress,
      method_not_allowed: ERROR_STATUS.method_not_allowed, csrf_failed: ERROR_STATUS.csrf_failed,
    }).toEqual({
      auth_not_configured: 503, budget_exceeded: 429, budget_not_configured: 503, upstream_busy: 503,
      refusal: 422, max_tokens: 422, context_full: 413, history_too_long: 400, approve_in_progress: 409,
      method_not_allowed: 405, csrf_failed: 403,
    });
    for (const c of RETRY_AFTER_CODES) expect([429, 503]).toContain(ERROR_STATUS[c]);
  });
  it("carries approve-time reasons in flags, and only when there are some", () => {
    const body = errorBody("content_flagged", "This change needs another look.", ["src/x.ts: mentions process.env"]);
    expect(readApiError(body)?.flags).toEqual(["src/x.ts: mentions process.env"]);
    expect(errorBody("conflict", "Main moved.", [])).toEqual({ error: { code: "conflict", message: "Main moved." } });
  });
  it("auth codes are 401/403/503 and every one is in ERROR_STATUS", () => {
    for (const c of AUTH_ERROR_CODES) expect([401, 403, 503]).toContain(ERROR_STATUS[c]);
    expect(AUTH_ERROR_CODES).toContain("csrf_failed");
    expect(AUTH_ERROR_CODES).toContain("auth_not_configured");
  });
  it("parity: the auth guard's errors use the statuses in ERROR_STATUS", async () => {
    // Round B: auth.ts imports AUTH_ERROR_CODES from contracts and re-exports it. Until then, only the
    // codes its AuthError already knows are compared; once it exports the list, every code must match.
    const auth = (await import("../../netlify/functions/_shared/auth")) as unknown as {
      AuthError: new (code: string) => { status: number; code: string };
      AUTH_ERROR_CODES?: readonly string[];
    };
    if (auth.AUTH_ERROR_CODES !== undefined) expect([...auth.AUTH_ERROR_CODES].sort()).toEqual([...AUTH_ERROR_CODES].sort());
    let compared = 0;
    for (const c of AUTH_ERROR_CODES) {
      const status = new auth.AuthError(c).status;
      if (status === undefined && auth.AUTH_ERROR_CODES === undefined) continue;
      expect(status, c).toBe(ERROR_STATUS[c]);
      compared++;
    }
    expect(compared).toBeGreaterThanOrEqual(9);
  });
});

describe("drinks", () => {
  it("accepts a TheCocktailDB recipe and rejects foreign image hosts", () => {
    expect(Recipe.parse(margarita).name).toBe("Margarita");
    expect(Recipe.safeParse({ ...margarita, image: "https://evil.test/x.jpg" }).success).toBe(false);
    expect(Recipe.safeParse({ ...margarita, id: "11007; drop" }).success).toBe(false);
    expect(Recipe.safeParse({ ...margarita, image: "https://www.thecocktaildb.com.evil.test/images/x.jpg" }).success).toBe(false);
    expect(Recipe.safeParse({ ...margarita, image: "https://www.thecocktaildb.com/drink/x.jpg" }).success).toBe(false);
  });
  it("keeps upstream tags (default []) so a tag-only IBA drink keeps its bonus", () => {
    expect(Recipe.parse(margarita).tags).toEqual([]);
    expect(tagsFrom(" IBA, ContemporaryClassic ,,IBA")).toEqual(["IBA", "ContemporaryClassic"]);
    expect(tagsFrom(null)).toEqual([]);
    const tagged = Recipe.parse({ ...margarita, iba: null, tags: ["IBA"] });
    expect(toDrinkRecord(tagged).strTags).toBe("IBA");
    expect(toDrinkRecord(Recipe.parse(margarita)).strTags).toBeNull();
    expect(Recipe.safeParse({ ...margarita, tags: ["x".repeat(41)] }).success).toBe(false);
    expect(Recipe.safeParse({ ...margarita, tags: Array.from({ length: 21 }, (_, i) => `t${i}`) }).success).toBe(false);
  });
  it("versions every response and carries no popularity numbers", () => {
    expect(PicksResponse.parse({ version: 1, kind: "classic", day: "2026-11-28", drinks: [margarita] }).kind).toBe("classic");
    expect(PicksResponse.safeParse({ version: 2, kind: "classic", day: "2026-11-28", drinks: [] }).success).toBe(false);
    const withCount = PicksResponse.parse({ version: 1, kind: "popular", day: "2026-11-28", drinks: [{ ...margarita, popularity: 99 }] });
    expect(withCount.drinks[0]).not.toHaveProperty("popularity");
    expect(PicksResponse.parse({ version: 1, kind: "classic", day: dayOf(new Date("2026-11-28T12:00:00Z")), drinks: [], count: 5 })).not.toHaveProperty("count");
    expect(PicksResponse.safeParse({ version: 1, kind: "trending", day: "2026-11-28", drinks: [] }).success).toBe(false);
    expect(LookupResponse.parse({ version: 1, drink: margarita }).drink.id).toBe("11007");
    expect(CandidatesResponse.parse({ version: 1, drinks: [] }).drinks).toEqual([]);
  });
  it("validates lookup and candidates queries", () => {
    expect(LookupQuery.safeParse({ id: "11007" }).success).toBe(true);
    expect(LookupQuery.safeParse({ id: "abc" }).success).toBe(false);
    const q = CandidatesQuery.parse(candidatesQueryFrom(new URLSearchParams(candidatesSearch([" Gin", "lime  juice", "gin"]))));
    expect(q.i).toEqual(["gin", "lime juice"]);
    expect(CandidatesQuery.safeParse(candidatesQueryFrom(new URLSearchParams("i=gin&admin=1"))).success).toBe(false);
    expect(CandidatesQuery.safeParse({ i: [] }).success).toBe(false);
    expect(CandidatesQuery.safeParse({ i: ["<script>"] }).success).toBe(false);
  });
  it("normalises ingredient lists so equal bars hit the same cache entry", () => {
    expect(normaliseIngredients(["Lime Juice", "gin", " GIN "])).toEqual(["gin", "lime juice"]);
    expect(candidatesSearch(["b", "a"])).toBe(candidatesSearch(["A", "B"]));
  });
  it("adapts a recipe to the flat record the scoring module reads", () => {
    const rec = toDrinkRecord(Recipe.parse(margarita));
    expect(rec.strIngredient1).toBe("Tequila");
    expect(rec.strMeasure2).toBeNull();
    expect(rec.strIBA).toBe("Contemporary Classics");
  });
});

describe("vision", () => {
  const image = { mediaType: "image/jpeg", data: "A".repeat(200) };
  it("accepts a resized photo in bar or food mode", () => {
    expect(VisionRequest.safeParse({ mode: "bar", image }).success).toBe(true);
    expect(VisionRequest.safeParse({ mode: "food", image }).success).toBe(true);
  });
  it("rejects other modes, other types, oversize or non-base64 data and extra keys", () => {
    expect(VisionRequest.safeParse({ mode: "weather", image }).success).toBe(false);
    expect(VisionRequest.safeParse({ mode: "bar", image: { ...image, mediaType: "image/gif" } }).success).toBe(false);
    expect(VisionRequest.safeParse({ mode: "bar", image: { ...image, data: "A".repeat(MAX_IMAGE_BASE64_CHARS + 4) } }).success).toBe(false);
    expect(VisionRequest.safeParse({ mode: "bar", image: { ...image, data: "<svg>".repeat(40) } }).success).toBe(false);
    expect(VisionRequest.safeParse({ mode: "bar", image, model: "x" }).success).toBe(false);
  });
  it("keeps the request well under the 6 MB function payload limit", () => {
    expect(MAX_IMAGE_BASE64_CHARS).toBeLessThan(6 * 1024 * 1024 * 0.8);
  });
  it("parses both response modes", () => {
    expect(VisionResponse.parse({ version: 1, mode: "bar", items: [{ name: "gin", seen: "Tanqueray", confidence: 0.9 }], dish: null }).items).toHaveLength(1);
    expect(VisionResponse.parse({ version: 1, mode: "food", items: [], dish: { name: "Tacos", flavours: ["spicy"] } }).dish?.name).toBe("Tacos");
    expect(VisionResponse.safeParse({ version: 1, mode: "bar", items: [{ name: "gin", seen: null, confidence: 2 }], dish: null }).success).toBe(false);
  });
});

describe("console", () => {
  const card = {
    id: "software-architect", firstName: "Ines", role: "Architecture, contracts, ADRs", modelAlias: "opus",
    modelLabel: "Claude Opus", color: "blue", personality: "Pragmatic and calm.",
    skills: ["architecture-and-contracts"], knowledgeFiles: ["knowledge/software-architect/docs/adr-nygard.md"],
  };
  it("parses agent cards without any model ID field", () => {
    const r = AgentsResponse.parse({ version: 1, agents: [{ ...card, model: "x", apiModel: "y", systemPrompt: "z" }] });
    expect(Object.keys(r.agents[0] ?? {}).sort()).toEqual(
      ["color", "firstName", "id", "knowledgeFiles", "modelAlias", "modelLabel", "personality", "role", "skills"]);
  });
  it("rejects an unknown alias, a model ID as label, a stray colour and non-knowledge paths", () => {
    const one = (patch: object) => AgentsResponse.safeParse({ version: 1, agents: [{ ...card, ...patch }] }).success;
    expect(one({ modelAlias: "gpt" })).toBe(false);
    expect(one({ modelLabel: ["claude", "opus", "5", "5"].join("-") })).toBe(false);
    expect(one({ color: "#ff0000" })).toBe(false);
    expect(one({ color: null })).toBe(true);
    expect(one({ knowledgeFiles: [".env"] })).toBe(false);
  });

  const u = (content = "hi") => ({ role: "user" as const, content });
  const a = (content = "ok") => ({ role: "assistant" as const, content });
  const chat = (messages: object[], extra: object = {}) => ({ agent: "qa-engineer", messages, ...extra });
  it("accepts alternating text history that starts and ends with the user", () => {
    expect(ChatRequest.safeParse(chat([u()])).success).toBe(true);
    expect(ChatRequest.safeParse(chat([u(), a(), u()])).success).toBe(true);
  });
  it("rejects bad shape as bad_request: order, extra keys, non-text content, bad agent, a model", () => {
    for (const body of [
      chat([a()]), chat([u(), u()]), chat([u(), a()]), chat([u()], { system: "x" }), chat([u()], { model: "x" }),
      chat([{ role: "user", content: [{ type: "tool_result", content: "x" }] }]), chat([{ role: "system", content: "x" }]),
      { agent: "../etc", messages: [u()] }, chat([]),
    ]) expect(parseChatRequest(body)).toEqual({ ok: false, code: "bad_request" });
  });
  it("rejects over-limit history as history_too_long (40 messages, 32 KB each, 160 KB total, UTF-8)", () => {
    const many = Array.from({ length: 41 }, (_, i) => (i % 2 === 0 ? u() : a()));
    expect(parseChatRequest(chat(many))).toEqual({ ok: false, code: "history_too_long" });
    expect(parseChatRequest(chat(many.slice(0, 39))).ok).toBe(true);
    expect(parseChatRequest(chat([u("x".repeat(MAX_CHAT_MESSAGE_BYTES + 1))]))).toEqual({ ok: false, code: "history_too_long" });
    expect(parseChatRequest(chat([u("x".repeat(MAX_CHAT_MESSAGE_BYTES))])).ok).toBe(true);
    // 11,000 three-byte chars = 33,000 bytes: under 32 K chars, over 32 KB.
    expect(parseChatRequest(chat([u("€".repeat(11_000))]))).toEqual({ ok: false, code: "history_too_long" });
    const big = "x".repeat(30 * 1024);
    const five = [u(big), a(big), u(big), a(big), u(big)];
    expect(5 * 30 * 1024).toBeLessThan(MAX_CHAT_HISTORY_BYTES);
    expect(parseChatRequest(chat(five)).ok).toBe(true);
    expect(parseChatRequest(chat([...five, a(big), u(big)]))).toEqual({ ok: false, code: "history_too_long" });
  });
  it("round-trips SSE frames and ignores garbage", () => {
    const events: ChatEvent[] = [
      { type: "start", version: 1 }, { type: "text", text: "line 1\nline 2" },
      { type: "tool", name: "read_file", status: "running", label: "Reading src/lib/match.ts" },
      { type: "proposal", proposalId: "p-20261128-7f3c9a" }, { type: "continue" }, { type: "done" },
      { type: "error", error: { code: "budget_exceeded", message: "Daily limit reached." } },
    ];
    for (const ev of events) {
      const frame = sseFrame(ev);
      expect(frame.endsWith("\n\n")).toBe(true);
      expect(frame.trimEnd().includes("\n")).toBe(false);
      expect(parseSseFrame(frame)).toEqual(ev);
    }
    expect(parseSseFrame(`event: done\n${sseFrame({ type: "done" })}`)).toEqual({ type: "done" });
    expect(parseSseFrame("data: {not json}\n\n")).toBeNull();
    expect(parseSseFrame(": ping\n\n")).toBeNull();
    expect(parseSseFrame(sseFrame({ type: "tool", label: "x" } as unknown as ChatEvent))).toBeNull();
    expect(parseSseFrame(sseFrame({ type: "proposal", proposalId: "job:1:2" } as unknown as ChatEvent))).toBeNull();
  });
  it("parses proposal and decision responses", () => {
    const proposal = { id: "p-20261128-7f3c9a", agent: "mobile-pwa-expert", summary: "Add mocktail toggle", status: "pending",
      createdAt: "2026-11-28T10:00:00.000Z", paths: ["src/views/home.ts"],
      files: [{ path: "src/views/home.ts", action: "update", content: "new", baseContent: "old" }],
      flags: [], commitSha: null, commitUrl: null };
    expect(ProposalResponse.parse({ version: 1, proposal }).proposal.files).toHaveLength(1);
    expect(ProposalResponse.safeParse({ version: 1, proposal: { ...proposal, summary: "x".repeat(501) } }).success).toBe(false);
    expect(ProposalResponse.safeParse({ version: 1, proposal: { ...proposal, id: "job:1" } }).success).toBe(false);
    expect(DecisionRequest.safeParse({}).success).toBe(true);
    expect(DecisionRequest.safeParse({ force: true }).success).toBe(false);
    expect(DecisionResponse.parse({ version: 1, proposal: { id: "p-20261128-7f3c9a", status: "committed",
      commitSha: "a".repeat(40), commitUrl: "https://github.com/owner/repo/commit/abc" } }).proposal.status).toBe("committed");
  });
  it("shows content null exactly for deletes and baseContent null exactly for creates", () => {
    expect(ProposalFile.safeParse({ path: "src/a.ts", action: "delete", content: null, baseContent: "old" }).success).toBe(true);
    expect(ProposalFile.safeParse({ path: "src/a.ts", action: "delete", content: "", baseContent: "old" }).success).toBe(false);
    expect(ProposalFile.safeParse({ path: "src/a.ts", action: "update", content: null, baseContent: "old" }).success).toBe(false);
    expect(ProposalFile.safeParse({ path: "src/a.ts", action: "create", content: "x", baseContent: null }).success).toBe(true);
    expect(ProposalFile.safeParse({ path: "src/a.ts", action: "create", content: "x", baseContent: "y" }).success).toBe(false);
  });
});

describe("endpoint registry obeys the decisions", () => {
  it("uses exactly the two Free-plan rate-limit rules: drinks and vision (D3, D8 #5)", () => {
    expect(rateLimitedFunctions()).toEqual(["drinks", "vision"]);
  });
  it("drinks are public, vision is signed-in, console is super_admin (D8 #4)", () => {
    for (const e of ENDPOINTS) {
      if (e.path.startsWith("/api/drinks/")) expect(e.auth).toBe("public");
      if (e.path === "/api/vision") expect(e.auth).toBe("signed_in");
      if (e.path.startsWith("/api/console/")) expect(e.auth).toBe("super_admin");
    }
  });
  it("every costly endpoint needs sign-in; nothing private is publicly cached", () => {
    for (const e of ENDPOINTS) {
      if (e.costly) expect(e.auth).not.toBe("public");
      if (e.auth !== "public") expect(e.cache).toBe("no-store");
    }
    expect(guardedFunctions()).not.toContain("drinks");
  });
  it("state-changing console routes have request checks; only Approve needs a recent sign-in", () => {
    for (const e of ENDPOINTS.filter((x) => x.path.startsWith("/api/console/") && x.method === "POST")) expect(e.requestChecks).toBe(true);
    expect(ENDPOINTS.filter((e) => e.recentSignIn).map((e) => e.path)).toEqual(["/api/console/proposals/:id/approve"]);
  });
  it("streams only chat; v1 has no background jobs (D8 follow-up)", () => {
    expect(ENDPOINTS.filter((e) => e.kind === "stream").map((e) => e.fn)).toEqual(["console-chat"]);
    expect(ENDPOINTS.every((e) => e.kind === "sync" || e.kind === "stream")).toBe(true);
    expect(ENDPOINTS.some((e) => /jobs|background/.test(e.fn) || /jobs|background/.test(e.path))).toBe(false);
  });
  it("names the guard each route calls first, and the guard matches the route's needs", () => {
    for (const e of ENDPOINTS) {
      if (e.auth === "public") expect(e.guard).toBe("none");
      else expect(GUARD_NAMES).toContain(e.guard);
      if (e.auth === "signed_in") expect(e.guard).toBe("requireUser");
      if (e.recentSignIn) expect(e.guard).toBe("requireRecentSuperAdmin");
      else if (e.requestChecks) expect(e.guard).toBe("requireConsoleWrite");
      else if (e.auth === "super_admin") expect(e.guard).toBe("requireSuperAdmin");
    }
    expect(guardsFor("console-proposals")).toEqual(["requireConsoleWrite", "requireRecentSuperAdmin", "requireSuperAdmin"]);
  });
});

describe("app routes", () => {
  it("lists exactly the fifteen routes of ADR 0002", () => {
    expect(APP_ROUTES.map((r) => r.pattern)).toEqual([
      "/", "/drink/:id", "/bar", "/results", "/snap", "/favourites", "/how-it-works", "/resources", "/settings",
      "/console", "/console/agents/:id", "/console/proposals/:id", "/auth/callback", "/auth/confirm", "/auth/reset",
    ]);
    expect(APP_ROUTES.some((r) => r.pattern.startsWith("/agents"))).toBe(false);
  });
  it("produces _redirects lines that never rewrite /api/*", () => {
    const lines = expectedRedirectLines();
    expect(lines).toContain("/drink/* /index.html 200");
    expect(lines.some((l) => l.startsWith("/api"))).toBe(false);
    expect(new Set(lines).size).toBe(lines.length);
  });
  it("parses _redirects (comments, spacing) and reads the current file", () => {
    expect(parseRedirects("# c\n/snap    /index.html   200  # x\n\n")).toEqual(["/snap /index.html 200"]);
    const current = parseRedirects(readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8"));
    expect([...current].sort()).toEqual([...expectedRedirectLines()].sort());
  });
  it("lazy-mounts the console and the auth pages", () => {
    expect(APP_ROUTES.filter((r) => r.mount === "console").map((r) => r.id)).toEqual(["console", "console-agent", "console-proposal"]);
    expect(APP_ROUTES.filter((r) => r.mount === "console").every((r) => r.auth === "super_admin")).toBe(true);
    expect(APP_ROUTES.filter((r) => r.mount === "auth").every((r) => r.pattern.startsWith("/auth/"))).toBe(true);
  });
});

describe("blobs and allow-list vectors", () => {
  it("uses short store names and keys", () => {
    for (const s of Object.values(BLOB_STORES)) expect(s.length).toBeLessThanOrEqual(64);
    expect(blobKeys.filterByIngredient(" Lime Juice ")).toBe("filter:i:lime%20juice");
    expect(blobKeys.claudeTokens(dayOf(new Date("2026-11-28T23:59:00Z")))).toBe("claude-tokens:2026-11-28");
  });
  it("has exactly the three v1 stores (no jobs, no ratelimit, no catalog)", () => {
    expect(Object.values(BLOB_STORES).sort()).toEqual(["budgets", "cocktaildb", "proposals"]);
  });
  it("builds budget keys from a validated sub and day; vision gets at most 70 %", () => {
    const sub = "3f1c2b4a-1d2e-4f5a-8b9c-0d1e2f3a4b5c";
    expect(blobKeys.visionTokens("2026-11-28")).toBe("vision-tokens:2026-11-28");
    expect(blobKeys.visionCalls(sub, "2026-11-28")).toBe(`vision-calls:${sub}:2026-11-28`);
    expect(blobKeys.consoleCount("messages", sub, "2026-11-28")).toBe(`console:messages:${sub}:2026-11-28`);
    expect(blobKeys.consoleCount("proposals", sub.toUpperCase(), "2026-11-28")).toBe(`console:proposals:${sub}:2026-11-28`);
    expect(() => blobKeys.visionCalls("someone@example.test", "2026-11-28")).toThrow();
    expect(() => blobKeys.visionCalls(`${sub}:x`, "2026-11-28")).toThrow();
    expect(() => blobKeys.claudeTokens("2026-11-28:x")).toThrow();
    expect(() => blobKeys.proposal("job:1")).toThrow();
    expect(blobKeys.picks("classic", "2026-11-28")).toBe("picks:classic:2026-11-28");
    expect(VISION_BUDGET_SHARE).toBe(0.7);
  });
  it("covers every D8 #10 write-deny addition and never overlaps", () => {
    for (const p of ["src/shared/contracts/errors.ts", "sw/sw.ts", "src/pages/console/mount.ts", "docs/decisions.md"]) {
      expect(WRITE_MUST_DENY).toContain(p);
    }
    expect(WRITE_MUST_ALLOW.filter((p) => WRITE_MUST_DENY.includes(p))).toEqual([]);
  });
});
