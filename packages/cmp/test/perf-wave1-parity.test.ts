import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/index.ts";
import { CONSENT_COOKIE, readConsentCookieAndGpc } from "../src/cookie.ts";

const clearCookies = () =>
  document.cookie.split(";").forEach((c) => {
    const k = c.split("=")[0]?.trim();
    if (k) document.cookie = `${k}=; Max-Age=0; Path=/`;
  });

beforeEach(() => clearCookies());
afterEach(() => clearCookies());

describe("CMP Wave 1 single-read cookie init & parity", () => {
  it("reads document.cookie once on createCmp init and preserves stored GPC even when policyRevision changes", () => {
    const now = 1_700_000_005_000;
    const stored = {
      v: 1,
      rev: "old-rev",
      c: { a: 1, m: 1, p: 1, s: 1 },
      rg: "US-CA",
      rl: "us-ca",
      t: now - 1_000,
      act: "accept_all",
      gpc: now - 2_000,
    };
    document.cookie = `${CONSENT_COOKIE}=${encodeURIComponent(JSON.stringify(stored))}; Path=/`;

    const cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
    let cookieReads = 0;
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get() {
        cookieReads += 1;
        return cookieDesc.get!.call(this);
      },
      set(v: string) {
        cookieDesc.set!.call(this, v);
      },
    });

    try {
      const cmp = createCmp({ region: "US-CA", policyRevision: "new-rev", google: false, shopify: { install: false }, now: () => now }, window);
      expect(cookieReads).toBe(1);
      // Choice from old-rev must be invalidated, while the stored GPC objection timestamp MUST survive.
      expect(cmp.getState().choice).toBeNull();
      expect(cmp.getState().gpc).toBe(true);
      expect(cmp.getState().categories.marketing).toBe(false);
      cmp.destroy();
    } finally {
      delete (document as unknown as { cookie?: string }).cookie;
    }

    // Verify helper handles cookie prefix collisions and malformed JSON safely.
    document.cookie = `prefix_${CONSENT_COOKIE}=ignored; Path=/`;
    const parsed = readConsentCookieAndGpc(document, { policyRevision: "new-rev", now });
    expect(parsed.stored).toBeNull();
    expect(parsed.gpc).toBe(now - 2_000);
  });
});
