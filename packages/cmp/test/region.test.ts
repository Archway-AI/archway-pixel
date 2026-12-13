import { describe, expect, it } from "vitest";
import { REGION_RULES, parseRegion, regionFromHeaders, resolveRegion, ruleForRegion } from "../src/region.ts";

describe("region rules table", () => {
  it.each([
    ["DE", "eea", "opt-in"], ["FR", "eea", "opt-in"], ["NO", "eea", "opt-in"], ["GB", "uk", "opt-in"], ["CH", "ch", "opt-in"],
    ["CA-ON", "ca", "opt-in"], ["CA-QC", "ca-qc", "opt-in"], ["MX", "mx", "opt-in"],
    ["US-CA", "us-ca", "opt-out"], ["US-CO", "us-co", "opt-out"], ["US-NY", "us", "opt-out"], ["US-TX", "us", "opt-out"],
    ["US", "fallback", "opt-in"], ["AU", "fallback", "opt-in"], ["CA", "fallback", "opt-in"],
  ])("%s -> %s (%s)", (code, id, model) => {
    const rule = ruleForRegion(parseRegion(code));
    expect(rule.id).toBe(id);
    expect(rule.model).toBe(model);
    expect(rule.defaults.analytics).toBe(model === "opt-out");
  });

  it("no region or bad input selects the strict fallback", () => {
    expect(ruleForRegion(null)).toBe(REGION_RULES.fallback);
    expect(parseRegion("Germany")).toBeNull();
    expect(parseRegion({ country: "US", province: 7 })).toBeNull();
  });

  it("applies per-shop overrides, most specific first", () => {
    const overrides = { US: "opt-in" as const, "US-CA": { model: "opt-out" as const, defaults: { saleOfData: false } }, AU: { id: "au", model: "opt-out" as const } };
    expect(ruleForRegion(parseRegion("US-NY"), overrides).model).toBe("opt-in");
    const ca = ruleForRegion(parseRegion("US-CA"), overrides);
    expect(ca).toMatchObject({ id: "us-ca", model: "opt-out", defaults: { analytics: true, marketing: true, saleOfData: false } });
    expect(ruleForRegion(parseRegion("AU"), overrides)).toMatchObject({ id: "au", model: "opt-out" });
    expect(ruleForRegion(parseRegion("DE"), overrides).id).toBe("eea");
  });
});

describe("region sources", () => {
  it("reads Vercel then Cloudflare headers, failing closed on junk", () => {
    expect(regionFromHeaders(new Headers({ "x-vercel-ip-country": "US", "x-vercel-ip-country-region": "CA" }))).toEqual({ country: "US", province: "CA" });
    expect(regionFromHeaders({ "CF-IPCountry": "de" })).toEqual({ country: "DE" });
    expect(regionFromHeaders({ "cf-ipcountry": "XX" })).toBeNull();
    expect(regionFromHeaders({ "cf-ipcountry": "T1" })).toBeNull();
    expect(regionFromHeaders(new Headers([["x-vercel-ip-country", "US"], ["x-vercel-ip-country", "DE"]]))).toBeNull();
    expect(regionFromHeaders(undefined)).toBeNull();
  });

  it("prefers config.region, then window.__ARCHWAY_REGION__, then the meta tag", () => {
    document.head.innerHTML = '<meta name="archway-region" content="US-CA">';
    const win = window as Window & { __ARCHWAY_REGION__?: unknown };
    expect(resolveRegion(undefined, window)).toEqual({ country: "US", province: "CA" });
    win.__ARCHWAY_REGION__ = "GB";
    expect(resolveRegion(undefined, window)).toEqual({ country: "GB" });
    expect(resolveRegion({ country: "de" }, window)).toEqual({ country: "DE" });
    delete win.__ARCHWAY_REGION__;
    document.head.innerHTML = "";
    expect(resolveRegion(undefined, window)).toBeNull();
  });
});
