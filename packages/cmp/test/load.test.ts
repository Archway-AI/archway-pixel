import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/cmp.ts";
import { reset, setGpc, w } from "./helpers.ts";

const again = (config: Parameters<typeof createCmp>[0]) => { delete w.Shopify; delete w.dataLayer; delete w.gtag; return createCmp(config); };

describe("loading a stored choice fails closed", () => {
  beforeEach(reset);
  afterEach(reset);

  it("carries an opt-out region's objections into another opt-out rule", () => {
    createCmp({ region: "US-CA" }).save({ analytics: true, marketing: true, preferences: true, saleOfData: false });
    const ny = again({ region: "US-NY" });
    expect(ny.getState()).toMatchObject({ choice: { saleOfData: false }, consentScope: "analytics" });
    expect((w.Shopify!.customerPrivacy as { saleOfDataAllowed(): boolean }).saleOfDataAllowed()).toBe(false);
    expect((w.dataLayer as IArguments[]).map((a) => Array.from(a)).at(-1)).toEqual(["consent", "update", expect.objectContaining({ ad_user_data: "denied" })]);
  });

  it("drops a grant but keeps a full refusal when moving into an opt-in rule (#395)", () => {
    createCmp({ region: "US-CA" }).acceptAll();
    expect(again({ region: "DE" }).getState().choice).toBeNull();
    reset();
    createCmp({ region: "US-CA" }).rejectAll();
    expect(again({ region: "DE" }).getState()).toMatchObject({ choice: { analytics: false }, consentScope: "denied" });
  });

  it("keeps a GPC objection for 180 days across a new policy revision", () => {
    let now = Date.UTC(2026, 11, 6);
    setGpc(true);
    createCmp({ region: "US-CA", policyRevision: "r1", now: () => now });
    setGpc(false);
    now += 30 * 86_400_000;
    const next = again({ region: "US-CA", policyRevision: "r2", now: () => now });
    expect(next.getState()).toMatchObject({ gpc: true, consentScope: "analytics", categories: { saleOfData: false, marketing: false } });
    now += 151 * 86_400_000;
    expect(again({ region: "US-CA", policyRevision: "r2", now: () => now }).getState()).toMatchObject({ gpc: false, consentScope: "marketing" });
  });
});
