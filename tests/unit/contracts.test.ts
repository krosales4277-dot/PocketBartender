// Contract tests: shapes accept good data and reject bad data, and the registries obey the
// decisions (D3, D7, D8). ADR: docs/adr/0002-full-app.md.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dayOf } from "../../src/shared/contracts/common";
import { ApiError, ERROR_CODES, ERROR_STATUS, errorBody, readApiError } from "../../src/shared/contracts/errors";
import {
  CandidatesQuery, CandidatesResponse, LookupQuery, LookupResponse, PicksResponse, Recipe,
  candidatesQueryFrom, candidatesSearch, normaliseIngredients, toDrinkRecord,
} from "../../src/shared/contracts/drinks";
import { MAX_IMAGE_BASE64_CHARS, VisionRequest, VisionResponse } from "../../src/shared/contracts/vision";
import {
  AgentsResponse, ChatRequest, DecisionRequest, DecisionResponse, JobResponse, ProposalResponse,
  parseSseFrame, sseFrame,
} from "../../src/shared/contracts/console";
import { ENDPOINTS, guardedFunctions, rateLimitedFunctions } from "../../src/shared/contracts/endpoints";
import { APP_ROUTES, expectedRedirectLines, parseRedirects } from "../../src/shared/contracts/routes";
import { BLOB_STORES, blobKeys } from "../../src/shared/contracts/blobs";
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
});

describe("drinks", () => {
  it("accepts a TheCocktailDB recipe and rejects foreign image hosts", () => {
    expect(Recipe.parse(margarita).name).toBe("Margarita");
    expect(Recipe.safeParse({ ...margarita, image: "https://evil.test/x.jpg" }).success).toBe(false);
    expect(Recipe.safeParse({ ...margarita, id: "11007; drop" }).success).toBe(false);
  });
  it("versions every response and carries no popularity numbers", () => {
    expect(PicksResponse.parse({ version: 1, kind: "classic", day: "2026-11-28", drinks: [margarita] }).kind).toBe("classic");
    expect(PicksResponse.safeParse({ version: 2, kind: "classic", day: "2026-11-28", drinks: [] }).success).toBe(false);
    const withCount = PicksResponse.parse({ version: 1, kind: "popular", day: "2026-11-28", drinks: [{ ...margarita, popularity: 99 }] });
    expect(withCount.drinks[0]).not.toHaveProperty("popularity");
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
  it("parses agents without any model field", () => {
    const r = AgentsResponse.parse({ version: 1, agents: [{ id: "software-architect", name: "Ines", description: "Architecture", color: null, model: "x" }] });
    expect(r.agents[0]).not.toHaveProperty("model");
  });
  it("requires chat to start and end with the user and rejects unknown keys", () => {
    expect(ChatRequest.safeParse({ agent: "qa-engineer", messages: [{ role: "user", content: "hi" }] }).success).toBe(true);
    expect(ChatRequest.safeParse({ agent: "qa-engineer", messages: [{ role: "assistant", content: "hi" }] }).success).toBe(false);
    expect(ChatRequest.safeParse({ agent: "qa-engineer", messages: [{ role: "user", content: "hi" }], system: "x" }).success).toBe(false);
    expect(ChatRequest.safeParse({ agent: "../etc", messages: [{ role: "user", content: "hi" }] }).success).toBe(false);
  });
  it("round-trips SSE frames and ignores garbage", () => {
    for (const ev of [
      { type: "start", version: 1 }, { type: "text", text: "line 1\nline 2" }, { type: "tool", label: "reading src/lib/match.ts" },
      { type: "proposal", proposalId: "p_7f3c" }, { type: "continue" }, { type: "done" },
      { type: "error", error: { code: "budget_exceeded", message: "Daily limit reached." } },
    ] as const) {
      const frame = sseFrame(ev);
      expect(frame.endsWith("\n\n")).toBe(true);
      expect(frame.trimEnd().includes("\n")).toBe(false);
      expect(parseSseFrame(frame)).toEqual(ev);
    }
    expect(parseSseFrame("data: {not json}\n\n")).toBeNull();
    expect(parseSseFrame(": ping\n\n")).toBeNull();
  });
  it("parses job, proposal and decision responses", () => {
    expect(JobResponse.parse({ version: 1, job: { id: "job_1", agent: "qa-engineer", status: "running",
      events: [{ seq: 1, at: "2026-11-28T10:00:00.000Z", label: "Reading files", proposalId: null }], proposalIds: [], error: null } }).job.status).toBe("running");
    const proposal = { id: "p_7f3c", agent: "mobile-pwa-expert", summary: "Add mocktail toggle", status: "pending",
      createdAt: "2026-11-28T10:00:00.000Z", paths: ["src/views/home.ts"],
      files: [{ path: "src/views/home.ts", action: "update", content: "new", baseContent: "old" }],
      flags: [], commitSha: null, commitUrl: null };
    expect(ProposalResponse.parse({ version: 1, proposal }).proposal.files).toHaveLength(1);
    expect(DecisionRequest.safeParse({}).success).toBe(true);
    expect(DecisionRequest.safeParse({ force: true }).success).toBe(false);
    expect(DecisionResponse.parse({ version: 1, proposal: { id: "p_7f3c", status: "committed",
      commitSha: "a".repeat(40), commitUrl: "https://github.com/owner/repo/commit/abc" } }).proposal.status).toBe("committed");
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
      if (e.path.startsWith("/api/console/") || e.fn === "agent-run-background") expect(e.auth).toBe("super_admin");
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
  it("streams only chat and runs only the agent job in the background", () => {
    expect(ENDPOINTS.filter((e) => e.kind === "stream").map((e) => e.fn)).toEqual(["console-chat"]);
    expect(ENDPOINTS.filter((e) => e.kind === "background").map((e) => e.fn)).toEqual(["agent-run-background"]);
  });
});

describe("app routes", () => {
  it("lists exactly the twelve routes of ADR 0002", () => {
    expect(APP_ROUTES.map((r) => r.pattern)).toEqual([
      "/", "/drink/:id", "/bar", "/snap", "/favourites", "/how-it-works", "/resources", "/settings",
      "/console", "/auth/callback", "/auth/confirm", "/auth/reset",
    ]);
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
    for (const l of current) expect(expectedRedirectLines()).toContain(l);
  });
  it("lazy-mounts the console and the auth pages", () => {
    expect(APP_ROUTES.filter((r) => r.mount === "console").map((r) => r.id)).toEqual(["console"]);
    expect(APP_ROUTES.filter((r) => r.mount === "auth").every((r) => r.pattern.startsWith("/auth/"))).toBe(true);
  });
});

describe("blobs and allow-list vectors", () => {
  it("uses short store names and keys", () => {
    for (const s of Object.values(BLOB_STORES)) expect(s.length).toBeLessThanOrEqual(64);
    expect(blobKeys.filterByIngredient(" Lime Juice ")).toBe("filter:i:lime%20juice");
    expect(blobKeys.budget("claude-tokens", dayOf(new Date("2026-11-28T23:59:00Z")))).toBe("claude-tokens:2026-11-28");
  });
  it("covers every D8 #10 write-deny addition and never overlaps", () => {
    for (const p of ["src/shared/contracts/errors.ts", "sw/sw.ts", "src/pages/console/mount.ts", "docs/decisions.md"]) {
      expect(WRITE_MUST_DENY).toContain(p);
    }
    expect(WRITE_MUST_ALLOW.filter((p) => WRITE_MUST_DENY.includes(p))).toEqual([]);
  });
});
