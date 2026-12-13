import { describe, expect, it } from "vitest";
import { GPC_OBJECTION_MS, applyGpc, gpcObjection, readGpc } from "../src/gpc.ts";
import { ALL } from "../src/types.ts";

describe("GPC", () => {
  it("reads only an exact true", () => {
    expect(readGpc({ globalPrivacyControl: true } as unknown as Navigator)).toBe(true);
    expect(readGpc({ globalPrivacyControl: "true" } as unknown as Navigator)).toBe(false);
    expect(readGpc({} as Navigator)).toBe(false);
    expect(readGpc(Object.defineProperty({}, "globalPrivacyControl", { get() { throw new Error("hostile page"); } }) as Navigator)).toBe(false);
    expect(readGpc(undefined)).toBe(false);
  });

  it("keeps an observed objection for 180 days", () => {
    const t = 1_000_000;
    expect(gpcObjection(true, undefined, t)).toEqual({ active: true, observedAt: t });
    expect(gpcObjection(false, t, t + GPC_OBJECTION_MS - 1)).toEqual({ active: true, observedAt: t });
    expect(gpcObjection(false, t, t + GPC_OBJECTION_MS)).toEqual({ active: false });
    expect(gpcObjection(false, t + 5, t)).toEqual({ active: false });
  });

  it("denies sale of data and caps marketing, leaving analytics and preferences", () => {
    expect(applyGpc(ALL, true)).toEqual({ analytics: true, marketing: false, preferences: true, saleOfData: false });
    expect(applyGpc(ALL, false)).toEqual(ALL);
  });
});
