import { describe, expect, it } from "vitest";
import { strategyFor } from "../../sw/routing";

const origin = "https://pb.example";
const pre = new Set(["/", "/assets/index-abc.js", "/manifest.webmanifest"]);
const s = (path: string, method = "GET", mode = "no-cors", base = origin) => strategyFor(new URL(path, base), method, mode, origin, pre);

describe("service worker routing", () => {
  it("never intercepts /api/* (any method, any mode)", () => {
    expect(s("/api/vision", "POST")).toBe("passthrough");
    expect(s("/api/drinks/lookup?id=1")).toBe("passthrough");
    expect(s("/api/console/agents", "GET", "navigate")).toBe("passthrough");
    expect(s("/api")).toBe("passthrough");
  });
  it("never intercepts cross-origin requests or non-GET", () => {
    expect(s("/rest/v1/profiles", "GET", "cors", "https://abc.supabase.co")).toBe("passthrough");
    expect(s("/", "POST", "navigate")).toBe("passthrough");
  });
  it("leaves /sw.js and /auth/* to the network", () => {
    expect(s("/sw.js")).toBe("passthrough");
    expect(s("/auth/callback", "GET", "navigate")).toBe("passthrough");
  });
  it("serves navigations with the shell fallback and precached files cache-first", () => {
    expect(s("/snap", "GET", "navigate")).toBe("navigation");
    expect(s("/assets/index-abc.js")).toBe("precache");
    expect(s("/not-precached.png")).toBe("passthrough");
  });
  it("does not treat /apiary as /api", () => {
    expect(s("/apiary", "GET", "navigate")).toBe("navigation");
  });
});
