import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/index.ts";
import { createBannerController } from "../src/banner/controller.ts";
import { CONSENT_COOKIE, readCookie } from "../src/cookie.ts";
import { reset, setGpc, w } from "./helpers.ts";

type Over = Parameters<typeof createCmp>[0];
const open = (over: Over = {}) => createCmp({ region: "US-CA", shopify: { install: false }, ...over }, window);
const openPlain = (over: Over = {}) => open({ google: false, ...over });
const commands = () => ((w.dataLayer ?? []) as IArguments[]).map((a) => Array.from(a));
const msgs = { saved: "saved", withdrawn: "withdrawn", opened: "opened" };
const cookie = () => JSON.parse(readCookie(document, CONSENT_COOKIE) ?? "null") as { rev: string; c: { a: number; m: number; p: number; s: number } | null; gpc?: number } | null;

beforeEach(() => reset());
afterEach(() => { reset(); setGpc(false); });

describe("a refusal made under another policy revision, then a save under the new one", () => {
  it("a partial save keeps the retained refusals", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const fresh = openPlain({ policyRevision: "2" });
    fresh.save({ preferences: true });
    expect(fresh.getState().categories).toEqual({ analytics: false, marketing: false, preferences: true, saleOfData: false });
    expect(cookie()).toMatchObject({ rev: "2", c: { a: 0, m: 0, p: 1, s: 0 } });
    fresh.destroy();
  });

  it("a partial save in the Shopify-compatible call keeps them too, and the visitor's explicit yes lifts one refusal only", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const fresh = openPlain({ policyRevision: "2" });
    fresh.save({ preferences: false });
    fresh.save({ analytics: true });
    expect(fresh.getState().categories).toMatchObject({ analytics: true, marketing: false, saleOfData: false });
    fresh.destroy();
  });

  it("accepting all lifts every refusal", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const fresh = openPlain({ policyRevision: "2" });
    fresh.acceptAll();
    expect(fresh.getState().categories).toMatchObject({ analytics: true, marketing: true, preferences: true, saleOfData: true });
    fresh.destroy();
  });

  it("the banner draft and its save carry the refusals", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const cmp = openPlain({ policyRevision: "2" });
    const banner = createBannerController(cmp, msgs);
    banner.dispatch({ type: "reopen" });
    expect(banner.getState().draft).toEqual({ analytics: false, marketing: false, preferences: false, saleOfData: false });
    banner.dispatch({ type: "toggle", category: "preferences", value: true });
    banner.dispatch({ type: "save" });
    expect(cmp.getState().categories).toMatchObject({ analytics: false, marketing: false, preferences: true });
    banner.destroy(); cmp.destroy();
  });

  it("a reopened banner shows what applies, not the stored choice, when a refusal came from another tab", () => {
    const cmp = openPlain({ policyRevision: "2" });
    cmp.save({ preferences: true }); // revision 2: analytics and marketing stay unspecified and on
    const banner = createBannerController(cmp, msgs);
    openPlain({ policyRevision: "1" }).withdraw(); // an older tab refuses; revision 2's cookie is replaced
    banner.dispatch({ type: "reopen" });
    expect(banner.getState().draft).toMatchObject({ analytics: false, marketing: false });
    banner.destroy(); cmp.destroy();
  });
});

describe("Google Consent Mode for an old refusal", () => {
  it("publishes the effective categories on a fresh page, once", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    delete w.dataLayer; delete w.gtag;
    const fresh = open({ policyRevision: "2" });
    const updates = commands().filter((c) => c[0] === "consent" && c[1] === "update");
    expect(updates).toHaveLength(1);
    expect(updates[0]![2]).toMatchObject({ analytics_storage: "denied", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    fresh.getState(); fresh.getState();
    expect(commands().filter((c) => c[0] === "consent" && c[1] === "update")).toHaveLength(1);
    fresh.destroy();
  });

  it("publishes no update when nothing differs from the defaults", () => {
    const fresh = open();
    expect(commands().filter((c) => c[1] === "update")).toHaveLength(0);
    fresh.destroy();
  });
});

describe("Global Privacy Control after an old refusal", () => {
  it("refreshing the objection keeps the refusal for the next page", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    setGpc(true);
    openPlain({ policyRevision: "2" }).destroy();
    expect(cookie()?.gpc).toBeTypeOf("number");
    setGpc(false);
    const next = openPlain({ policyRevision: "2" });
    expect(next.getState().categories).toMatchObject({ analytics: false, marketing: false });
    next.destroy();
  });
});
