import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCmp } from "../src/cmp.ts";
import type { ArchwayCustomerPrivacy } from "../src/shopify.ts";
import { events, reset, w } from "./helpers.ts";

const privacy = () => w.Shopify!.customerPrivacy as ArchwayCustomerPrivacy & Record<string, unknown>;

describe("window.Shopify.customerPrivacy", () => {
  beforeEach(reset);
  afterEach(reset);

  it("installs the documented surface plus archwayCmp, archwayRegion and policyRevision", () => {
    createCmp({ region: "US-CA", policyRevision: "2026-12" });
    const p = privacy();
    for (const m of ["analyticsProcessingAllowed", "marketingAllowed", "preferencesProcessingAllowed", "saleOfDataAllowed", "currentVisitorConsent", "shouldShowBanner", "saleOfDataRegion", "getRegion", "setTrackingConsent"])
      expect(typeof p[m]).toBe("function");
    expect(p.archwayCmp).toBe(true);
    expect(p.policyRevision).toBe("2026-12");
    expect(p.getRegion()).toBe("USCA");
    expect(p.archwayRegion).toBe("US-CA");
    expect(p.saleOfDataRegion()).toBe(true);
    expect(p.shouldShowBanner()).toBe(false);
    expect(p.analyticsProcessingAllowed()).toBe(true);
    expect(p.currentVisitorConsent()).toEqual({ analytics: "", marketing: "", preferences: "", sale_of_data: "" });
  });

  it("waits for an answer in an opt-in region, the way the pixel reads it", () => {
    createCmp({ region: "DE" });
    const p = privacy();
    expect(p.shouldShowBanner()).toBe(true);
    expect(p.analyticsProcessingAllowed() || !p.shouldShowBanner()).toBe(false); // pixel's `decided`
    expect(p.getRegion()).toBe("DE");
  });

  it("setTrackingConsent (callback and promise forms) saves, updates state first, then fires both events", async () => {
    createCmp({ region: "DE" });
    const seenInListener: boolean[] = [];
    document.addEventListener("visitorConsentCollected", () => seenInListener.push(privacy().analyticsProcessingAllowed()), { once: true });
    const collected = events("visitorConsentCollected");
    const archway = events("archway:consent");
    const cb = vi.fn();
    await expect(privacy().setTrackingConsent({ analytics: true, marketing: false, preferences: true, sale_of_data: false }, cb)).resolves.toBeUndefined();
    expect(cb).toHaveBeenCalledWith(undefined);
    expect(seenInListener).toEqual([true]);
    expect(collected.at(-1)).toEqual({ analyticsAllowed: true, marketingAllowed: false, preferencesAllowed: true, saleOfDataAllowed: false, firstPartyMarketingAllowed: false, thirdPartyMarketingAllowed: false });
    expect(archway.at(-1)).toMatchObject({ consentScope: "analytics", action: "custom", source: "api", decided: true, regionCode: "DE" });
    expect(privacy().currentVisitorConsent()).toEqual({ analytics: "yes", marketing: "no", preferences: "yes", sale_of_data: "no" });
    expect(privacy().shouldShowBanner()).toBe(false);
    expect(document.cookie).toContain("_archway_consent=");
    const bad = vi.fn();
    await expect(privacy().setTrackingConsent(null as never, bad)).rejects.toThrow();
    expect(bad.mock.calls[0]![0]).toHaveProperty("error");
  });

  it("does not fire visitorConsentCollected for a choice loaded from the cookie, only archway:consent (review L2: Shopify publishes it on a change)", () => {
    createCmp({ region: "DE", policyRevision: "r1" }).rejectAll();
    delete w.Shopify;
    const collected = events("visitorConsentCollected");
    const archway = events("archway:consent");
    createCmp({ region: "DE", policyRevision: "r1" });
    expect(collected).toHaveLength(0);
    expect(archway).toHaveLength(1);
    expect(privacy().currentVisitorConsent().analytics).toBe("no");
    delete w.Shopify;
    const fresh = events("visitorConsentCollected");
    createCmp({ region: "DE", policyRevision: "r2" });
    expect(fresh).toHaveLength(0);
    expect(privacy().shouldShowBanner()).toBe(true);
  });

  describe("a partial setTrackingConsent follows shopify.dev (review M1)", () => {
    it("US-CA: {sale_of_data:false} leaves analytics, marketing and preferences as they were, and reports '' for what was never set", async () => {
      createCmp({ region: "US-CA" });
      expect([privacy().analyticsProcessingAllowed(), privacy().marketingAllowed(), privacy().preferencesProcessingAllowed(), privacy().saleOfDataAllowed()]).toEqual([true, true, true, true]);
      await privacy().setTrackingConsent({ sale_of_data: false });
      expect([privacy().analyticsProcessingAllowed(), privacy().marketingAllowed(), privacy().preferencesProcessingAllowed(), privacy().saleOfDataAllowed()]).toEqual([true, true, true, false]);
      expect(privacy().currentVisitorConsent()).toEqual({ analytics: "", marketing: "", preferences: "", sale_of_data: "no" });
    });

    it("DE: {analytics:true} reports exactly shopify.dev's example, and later calls keep what was set", async () => {
      createCmp({ region: "DE" });
      await privacy().setTrackingConsent({ analytics: true });
      expect(privacy().currentVisitorConsent()).toEqual({ marketing: "", analytics: "yes", preferences: "", sale_of_data: "" });
      expect(privacy().marketingAllowed()).toBe(false);
      await privacy().setTrackingConsent({ sale_of_data: false });
      expect(privacy().currentVisitorConsent()).toEqual({ marketing: "", analytics: "yes", preferences: "", sale_of_data: "no" });
      expect(privacy().analyticsProcessingAllowed()).toBe(true);
      await privacy().setTrackingConsent({ marketing: true });
      expect(privacy().currentVisitorConsent()).toEqual({ marketing: "yes", analytics: "yes", preferences: "", sale_of_data: "no" });
    });

    it("keeps the unset values across a page load", async () => {
      createCmp({ region: "DE", policyRevision: "r1" });
      await privacy().setTrackingConsent({ analytics: true });
      delete w.Shopify;
      createCmp({ region: "DE", policyRevision: "r1" });
      expect(privacy().currentVisitorConsent()).toEqual({ marketing: "", analytics: "yes", preferences: "", sale_of_data: "" });
      expect(privacy().analyticsProcessingAllowed()).toBe(true);
    });

    it("a full call and Accept all report every category", async () => {
      const cmp = createCmp({ region: "DE" });
      await privacy().setTrackingConsent({ analytics: true, marketing: false, preferences: true, sale_of_data: false });
      expect(privacy().currentVisitorConsent()).toEqual({ analytics: "yes", marketing: "no", preferences: "yes", sale_of_data: "no" });
      cmp.acceptAll();
      expect(privacy().currentVisitorConsent()).toEqual({ analytics: "yes", marketing: "yes", preferences: "yes", sale_of_data: "yes" });
    });

    it("in an opt-in region a choice that leaves analytics unset is not an answer: the banner still shows and the pixel sees it as undecided", async () => {
      createCmp({ region: "DE" });
      await privacy().setTrackingConsent({ sale_of_data: false });
      expect(privacy().shouldShowBanner()).toBe(true);
      expect(privacy().analyticsProcessingAllowed()).toBe(false);
      await privacy().setTrackingConsent({ analytics: false });
      expect(privacy().shouldShowBanner()).toBe(false);
    });

    it("forwards only the categories that were set to Shopify's own setTrackingConsent", () => {
      const native = { setTrackingConsent: vi.fn((_c: unknown, cb: (d?: { error: string }) => void) => cb()) };
      w.Shopify = { customerPrivacy: native };
      createCmp({ region: "US-CA", shopify: { forward: true } });
      privacy().setTrackingConsent({ sale_of_data: false });
      expect(native.setTrackingConsent.mock.calls[0]![0]).toEqual({ sale_of_data: false });
    });
  });

  it("wraps Shopify's own object: our methods win, its other methods stay reachable, nothing is forwarded by default", () => {
    const native = { analyticsProcessingAllowed: () => true, consentId: () => "abc", setTrackingConsent: vi.fn() };
    w.Shopify = { customerPrivacy: native };
    const cmp = createCmp({ region: "DE" });
    expect(privacy().analyticsProcessingAllowed()).toBe(false);
    expect((privacy() as unknown as typeof native).consentId()).toBe("abc");
    cmp.acceptAll();
    expect(native.setTrackingConsent).not.toHaveBeenCalled();
    cmp.destroy();
    expect(w.Shopify!.customerPrivacy).toBe(native);
  });

  it("forwards to Shopify's setTrackingConsent when enabled, with headless keys, and checks the callback", () => {
    let allowed = false;
    const native = {
      analyticsProcessingAllowed: () => allowed,
      marketingAllowed: () => allowed,
      setTrackingConsent: vi.fn((_c: unknown, cb: (d?: { error: string }) => void) => cb()),
    };
    w.Shopify = { customerPrivacy: native };
    const onError = vi.fn();
    createCmp({ region: "DE", onError, shopify: { forward: true, headless: { headlessStorefront: true, checkoutRootDomain: "checkout.example.com", storefrontRootDomain: "example.com", storefrontAccessToken: "pub" } } });
    privacy().setTrackingConsent({ analytics: true, marketing: true, preferences: true, sale_of_data: true, storefrontAccessToken: "caller" });
    expect(native.setTrackingConsent.mock.calls[0]![0]).toEqual({ analytics: true, marketing: true, preferences: true, sale_of_data: true, headlessStorefront: true, checkoutRootDomain: "checkout.example.com", storefrontRootDomain: "example.com", storefrontAccessToken: "caller" });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("state differs") }), "shopify forward");
    onError.mockClear();
    allowed = false;
    native.setTrackingConsent.mockImplementationOnce((_c, cb) => cb({ error: "nope" }));
    privacy().setTrackingConsent({ analytics: false, marketing: false, preferences: false, sale_of_data: false });
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining("nope") }), "shopify forward");
  });

  it("wraps a Shopify object that arrives after ours, and replace mode drops delegation", () => {
    createCmp({ region: "US-CA" });
    w.Shopify!.customerPrivacy = { consentId: () => "late", analyticsProcessingAllowed: () => false };
    expect(privacy().archwayCmp).toBe(true);
    expect(privacy().analyticsProcessingAllowed()).toBe(true);
    expect((privacy() as unknown as { consentId(): string }).consentId()).toBe("late");
    reset();
    w.Shopify = { customerPrivacy: { consentId: () => "x" } };
    createCmp({ region: "DE", shopify: { mode: "replace" } });
    expect((privacy() as Record<string, unknown>).consentId).toBeUndefined();
  });

  it("a wrapped Shopify object does not report consent the visitor refused", () => {
    w.Shopify = { customerPrivacy: { thirdPartyMarketingAllowed: () => true, firstPartyMarketingAllowed: () => true } };
    createCmp({ region: "DE" });
    privacy().setTrackingConsent({ analytics: true, marketing: false, preferences: false, sale_of_data: false });
    const p = privacy() as unknown as { thirdPartyMarketingAllowed(): boolean; firstPartyMarketingAllowed(): boolean };
    expect(p.thirdPartyMarketingAllowed()).toBe(false);
    expect(p.firstPartyMarketingAllowed()).toBe(false);
  });

  it("answers each reader by value, and marketing and preferences follow the choice", () => {
    createCmp({ region: "DE" });
    expect([privacy().marketingAllowed(), privacy().preferencesProcessingAllowed(), privacy().saleOfDataAllowed(), privacy().analyticsProcessingAllowed()]).toEqual([false, false, false, false]);
    privacy().setTrackingConsent({ analytics: true, marketing: true, preferences: false, sale_of_data: false });
    expect([privacy().marketingAllowed(), privacy().preferencesProcessingAllowed(), privacy().saleOfDataAllowed(), privacy().analyticsProcessingAllowed()]).toEqual([true, false, false, true]);
  });

  it("provides loadFeatures for consent-tracking-api only when Shopify has none", async () => {
    createCmp({ region: "DE" });
    const load = w.Shopify!.loadFeatures as (f: unknown, cb: (e: Error | null) => void) => void;
    const ok = await new Promise((r) => load([{ name: "consent-tracking-api", version: "1.0" }], r));
    expect(ok).toBeNull();
    const err = await new Promise((r) => load([{ name: "other" }], r));
    expect(err).toBeInstanceOf(Error);
    reset();
    const theirs = vi.fn();
    w.Shopify = { loadFeatures: theirs };
    createCmp({ region: "DE" });
    expect(w.Shopify!.loadFeatures).toBe(theirs);
  });

  it("a throwing listener or onChange does not stop the save or the events", () => {
    const onError = vi.fn();
    const cmp = createCmp({ region: "DE", onError, onChange: () => { throw new Error("page bug"); } });
    cmp.subscribe(() => { throw new Error("listener bug"); });
    const archway = events("archway:consent");
    cmp.acceptAll();
    expect(archway).toHaveLength(1);
    expect(cmp.getState().consentScope).toBe("marketing");
    expect(onError).toHaveBeenCalledTimes(3); // onChange at init and at save, and the listener
  });
});
