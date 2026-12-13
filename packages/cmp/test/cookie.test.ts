import { afterEach, describe, expect, it } from "vitest";
import { CONSENT_COOKIE, packCategories, readConsentCookie, unpackCategories, writeConsentCookie } from "../src/cookie.ts";
import type { StoredConsent } from "../src/cookie.ts";
import { ALL } from "../src/types.ts";

const now = Date.UTC(2026, 11, 6);
const value: StoredConsent = { v: 1, rev: "2026-12", c: packCategories({ ...ALL, marketing: false }), rg: "US-CA", rl: "us-ca", t: now, act: "custom" };
const clear = () => { document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0`; };

describe("_archway_consent cookie", () => {
  afterEach(clear);

  it("round-trips compact JSON", () => {
    writeConsentCookie(document, value);
    expect(document.cookie).toContain(`${CONSENT_COOKIE}=`);
    const read = readConsentCookie(document, { policyRevision: "2026-12", now });
    expect(read).toEqual(value);
    expect(unpackCategories(read!.c!)).toEqual({ analytics: true, marketing: false, preferences: true, saleOfData: true });
  });

  it("invalidates on a changed policy revision, after 180 days, and on junk", () => {
    writeConsentCookie(document, value);
    expect(readConsentCookie(document, { policyRevision: "2027-01", now })).toBeNull();
    expect(readConsentCookie(document, { policyRevision: "2026-12", now: now + 180 * 86_400_000 })).toBeNull();
    document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent('{"v":1,"rev":"2026-12","c":{"a":2}}')}; Path=/`;
    expect(readConsentCookie(document, { policyRevision: "2026-12", now })).toBeNull();
    document.cookie = `${CONSENT_COOKIE}=not-json; Path=/`;
    expect(readConsentCookie(document, { policyRevision: "2026-12", now })).toBeNull();
  });

  it("writes SameSite=Lax, 180 days, and Secure only on https", () => {
    const writes: string[] = [];
    const fake = (protocol: string) => ({ location: { protocol }, set cookie(v: string) { writes.push(v); }, get cookie() { return ""; } }) as unknown as Document;
    writeConsentCookie(fake("http:"), value);
    writeConsentCookie(fake("https:"), value, { domain: ".example.com" });
    expect(writes[0]).toMatch(/; Path=\/; Max-Age=15552000; SameSite=Lax$/);
    expect(writes[1]).toMatch(/SameSite=Lax; Domain=\.example\.com; Secure$/);
  });
});
