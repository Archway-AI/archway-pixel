import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/index.ts";
import { CONSENT_COOKIE, readCookie } from "../src/cookie.ts";
import { reset, setGpc, w } from "./helpers.ts";

type Over = Parameters<typeof createCmp>[0];
const open = (over: Over = {}) => createCmp({ region: "US-CA", shopify: { install: false }, ...over }, window);
const openPlain = (over: Over = {}) => open({ google: false, ...over });
const commands = () => ((w.dataLayer ?? []) as IArguments[]).map((a) => Array.from(a));
const updates = () => commands().filter((c) => c[0] === "consent" && c[1] === "update");

beforeEach(() => reset());
afterEach(() => { reset(); setGpc(false); });

describe("a refusal made under another policy revision", () => {
  it("is not undone when the tab with the old revision returns", () => {
    const old = openPlain({ policyRevision: "1" });
    old.withdraw();
    const fresh = openPlain({ policyRevision: "2" });
    fresh.withdraw(); // the cookie now holds revision 2
    expect(old.getState().categories).toMatchObject({ analytics: false, marketing: false });
    old.destroy(); fresh.destroy();
  });

  it("still counts as a refusal for a page that loads under a new revision, and a grant under the old one does not count", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const refused = openPlain({ policyRevision: "2" });
    expect(refused.getState().categories).toMatchObject({ analytics: false, marketing: false });
    refused.destroy();
    reset();
    openPlain({ policyRevision: "1", region: "DE" }).acceptAll();
    const asked = openPlain({ policyRevision: "2", region: "DE" });
    expect(asked.getState().categories).toMatchObject({ analytics: false, marketing: false });
    expect(asked.getState().decided).toBe(false);
    expect(asked.getState().choice).toBeNull();
    asked.destroy();
  });

  it("a visitor who answers under the new revision is believed", () => {
    openPlain({ policyRevision: "1" }).withdraw();
    const fresh = openPlain({ policyRevision: "2" });
    fresh.acceptAll();
    expect(fresh.getState().categories.analytics).toBe(true);
    fresh.destroy();
  });
});

describe("a Global Privacy Control objection seen by one tab", () => {
  it("applies in an older tab, and a partial save there keeps it", () => {
    const older = openPlain();
    setGpc(true);
    const seen = openPlain(); // this tab observes the signal and stores it
    seen.destroy();
    setGpc(false);
    expect(older.getState().gpc).toBe(true);
    expect(older.getState().categories.marketing).toBe(false);
    older.save({ preferences: false });
    expect(readCookie(document, CONSENT_COOKIE)).toContain('"gpc":');
    expect(older.getState().gpc).toBe(true);
    older.destroy();
  });
});

describe("an answer saved by another tab", () => {
  it("tells local listeners and Google Consent Mode once, and nothing when nothing changed", () => {
    const a = open();
    const b = open();
    const heard: boolean[] = [];
    a.subscribe((s) => { heard.push(s.categories.analytics); a.getState(); }); // a listener that reads the state again does not recurse
    const before = updates().length;
    b.withdraw();
    expect(a.getState().categories.analytics).toBe(false);
    expect(heard).toEqual([false]);
    expect(updates().length).toBe(before + 2); // b's own update and a's, once each
    a.getState(); a.getState();
    expect(heard).toEqual([false]);
    expect(updates().length).toBe(before + 2);
    a.destroy(); b.destroy();
  });

  it("does not record a consent the other tab already recorded", () => {
    const beacons: string[] = [];
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: (url: string) => { beacons.push(url); return true; } });
    try {
      const a = open({ recordConsent: "/record", google: false });
      const b = openPlain();
      b.withdraw();
      a.getState();
      expect(beacons).toHaveLength(0);
      a.withdraw();
      expect(beacons).toEqual(["/record"]);
      a.destroy(); b.destroy();
    } finally { Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined }); }
  });
});
