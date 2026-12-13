import { describe, expect, it } from "vitest";
import { combineScopes, consentScope } from "../src/scope.ts";
import { ALL, NONE } from "../src/types.ts";

describe("consentScope", () => {
  it("is unknown without an answer", () => {
    expect(consentScope(null)).toBe("unknown");
    expect(consentScope({ decided: false, categories: ALL })).toBe("unknown");
  });
  it("maps the four values", () => {
    expect(consentScope({ decided: true, categories: NONE })).toBe("denied");
    expect(consentScope({ decided: true, categories: { ...NONE, marketing: true, saleOfData: true } })).toBe("denied");
    expect(consentScope({ decided: true, categories: { ...NONE, analytics: true } })).toBe("analytics");
    expect(consentScope({ decided: true, categories: ALL })).toBe("marketing");
  });
  it("caps at analytics for GPC and a sale-of-data opt-out", () => {
    expect(consentScope({ decided: true, categories: ALL, gpc: true })).toBe("analytics");
    expect(consentScope({ decided: true, categories: { ...ALL, saleOfData: false } })).toBe("analytics");
  });
  it("fails closed on a throwing snapshot", () => {
    const hostile = { decided: true, get categories(): typeof ALL { throw new Error("boom"); } };
    expect(consentScope(hostile)).toBe("unknown");
  });
});

describe("combineScopes", () => {
  it("ignores no-signal sources and takes the most restrictive", () => {
    expect(combineScopes([])).toBe("unknown");
    expect(combineScopes(["unknown", "unknown"])).toBe("unknown");
    expect(combineScopes(["unknown", "marketing"])).toBe("marketing");
    expect(combineScopes(["marketing", "analytics", "unknown"])).toBe("analytics");
    expect(combineScopes(["marketing", "denied"])).toBe("denied");
  });
});
