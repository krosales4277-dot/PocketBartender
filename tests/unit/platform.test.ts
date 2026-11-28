import { describe, expect, it } from "vitest";
import { installHelpFor, isIOS, isStandalone } from "../../src/lib/platform";

const iphone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15", platform: "iPhone", maxTouchPoints: 5 };
const ipad = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15", platform: "MacIntel", maxTouchPoints: 5 };
const mac = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 };
const pixel = { userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 7) Chrome/140.0 Mobile", platform: "Linux armv8l", maxTouchPoints: 5 };

describe("platform", () => {
  it("detects iPhone and iPadOS (which reports MacIntel with touch)", () => {
    expect(isIOS(iphone)).toBe(true);
    expect(isIOS(ipad)).toBe(true);
    expect(isIOS(mac)).toBe(false);
    expect(isIOS(pixel)).toBe(false);
  });
  it("detects standalone from display-mode or navigator.standalone", () => {
    expect(isStandalone(true, pixel)).toBe(true);
    expect(isStandalone(false, { ...iphone, standalone: true })).toBe(true);
    expect(isStandalone(false, iphone)).toBe(false);
  });
  it("shows iOS instructions on iPhone, browser-menu help elsewhere, nothing once installed", () => {
    expect(installHelpFor(false, iphone)).toBe("ios-instructions");
    expect(installHelpFor(false, pixel)).toBe("browser-menu");
    expect(installHelpFor(true, pixel)).toBe("installed");
  });
});
