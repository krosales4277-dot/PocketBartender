// GET /api/console/agents: kill switch, auth gates (401/403/503) and a clean card list.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { handle, type AgentsDeps } from "../../netlify/functions/console-agents.mts";
import { resetJwksCache } from "../../netlify/functions/_shared/auth";
import { AgentsResponse } from "../../src/shared/contracts/console";
import { SITE, createFakeSupabase } from "../helpers/fake-supabase";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const supa = createFakeSupabase();
beforeEach(() => resetJwksCache());

const deps = (over: Partial<AgentsDeps> = {}): AgentsDeps => ({
  env: { CONSOLE_ENABLED: "true" },
  auth: { env: supa.env, deps: { fetch: supa.fetch } },
  agents: { root: ROOT, warn: () => undefined },
  log: () => undefined,
  ...over,
});
const get = (token?: string) => new Request(`${SITE}/api/console/agents`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

describe("console-agents", () => {
  it("is switched off unless CONSOLE_ENABLED is exactly 'true', before auth or any I/O", async () => {
    for (const v of [undefined, "", "1", "TRUE", "yes"]) {
      const before = supa.calls.jwks + supa.calls.rest;
      const res = await handle(get(supa.token({ role: "super_admin" }).token), deps({ env: { CONSOLE_ENABLED: v } }));
      expect(res.status).toBe(502);
      expect(res.headers.get("x-pb-console-state")).toBe("disabled");
      expect(await res.json()).toEqual({ error: { code: "upstream_unavailable", message: "The Agents page isn't switched on yet." } });
      expect(supa.calls.jwks + supa.calls.rest).toBe(before);
    }
  });

  it("401 without a token, 403 for a user, 503 when sign-in isn't configured", async () => {
    expect((await handle(get(), deps())).status).toBe(401);
    const user = await handle(get(supa.token({ role: "user" }).token), deps());
    expect(user.status).toBe(403);
    expect(((await user.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    const nocfg = await handle(get(supa.token({ role: "super_admin" }).token), deps({ auth: { env: {}, deps: { fetch: supa.fetch } } }));
    expect(nocfg.status).toBe(503);
    expect(((await nocfg.json()) as { error: { code: string } }).error.code).toBe("auth_not_configured");
  });

  it("returns every agent card for a super_admin, with no prompt text and no model IDs", async () => {
    const res = await handle(get(supa.token({ role: "super_admin" }).token), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    const raw = await res.text();
    const body = AgentsResponse.parse(JSON.parse(raw));
    expect(body.agents.length).toBeGreaterThanOrEqual(13);
    expect(raw).not.toMatch(/claude-[a-z]+-\d/);
    expect(raw).not.toContain("## Before you answer");
    expect(body.agents.find((a) => a.id === "agent-console-engineer")?.modelLabel).toBe("Claude Opus 5.5");
  });
});
