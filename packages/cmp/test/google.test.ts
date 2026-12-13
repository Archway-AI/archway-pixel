import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCmp } from "../src/cmp.ts";
import { googleConsentMode } from "../src/google.ts";
import { ALL, NONE } from "../src/types.ts";
import { reset, setGpc, w } from "./helpers.ts";

const commands = () => (w.dataLayer as IArguments[]).map((a) => Array.from(a));
const denied = { ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", analytics_storage: "denied", functionality_storage: "denied", personalization_storage: "denied", security_storage: "granted" };
const granted = { ad_storage: "granted", ad_user_data: "granted", ad_personalization: "granted", analytics_storage: "granted", functionality_storage: "granted", personalization_storage: "granted", security_storage: "granted" };

describe("Google Consent Mode v2", () => {
  beforeEach(reset);
  afterEach(reset);

  it("maps categories with #395's googleConsent and never promotes analytics into ads", () => {
    expect(googleConsentMode(ALL)).toEqual(granted);
    expect(googleConsentMode(NONE)).toEqual(denied);
    expect(googleConsentMode({ ...NONE, analytics: true })).toEqual({ ...denied, analytics_storage: "granted" });
    expect(googleConsentMode({ ...ALL, saleOfData: false })).toMatchObject({ ad_storage: "granted", ad_user_data: "denied", ad_personalization: "denied" });
    expect(googleConsentMode(ALL, true)).toMatchObject({ ad_storage: "denied", ad_user_data: "denied", analytics_storage: "granted" });
  });

  it("creates dataLayer and gtag as Google documents, and pushes Arguments objects", () => {
    createCmp({ region: "DE" });
    expect(typeof w.gtag).toBe("function");
    const first = (w.dataLayer as unknown[])[0];
    expect(Object.prototype.toString.call(first)).toBe("[object Arguments]");
    expect(commands()).toEqual([["consent", "default", { ...denied, wait_for_update: 500 }]]);
  });

  it("defaults to granted in an opt-out region, minus GPC", () => {
    createCmp({ region: "US-CA", google: { waitForUpdate: 800 } });
    expect(commands()[0]).toEqual(["consent", "default", { ...granted, wait_for_update: 800 }]);
    reset();
    setGpc(true);
    createCmp({ region: "US-CA" });
    expect(commands()[0]![2]).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
  });

  it("updates on every change and for a stored choice, after the default", () => {
    const cmp = createCmp({ region: "DE", policyRevision: "p" });
    cmp.save({ analytics: true });
    cmp.acceptAll();
    expect(commands().map((c) => c.slice(0, 2))).toEqual([["consent", "default"], ["consent", "update"], ["consent", "update"]]);
    expect(commands()[2]![2]).toEqual(granted);
    delete w.dataLayer; delete w.gtag; delete w.Shopify;
    createCmp({ region: "DE", policyRevision: "p" });
    expect(commands()).toEqual([["consent", "default", { ...denied, wait_for_update: 500 }], ["consent", "update", granted]]);
  });

  it("keeps an existing gtag and can be turned off", () => {
    const gtag = vi.fn();
    w.gtag = gtag;
    createCmp({ region: "DE" });
    expect(gtag).toHaveBeenCalledWith("consent", "default", expect.objectContaining({ ad_storage: "denied" }));
    reset();
    createCmp({ region: "DE", google: false });
    expect(w.dataLayer).toBeUndefined();
    expect(w.gtag).toBeUndefined();
  });

  it("never adds a script element", () => {
    createCmp({ region: "US" }).acceptAll();
    expect(document.querySelectorAll("script").length).toBe(0);
  });
});
