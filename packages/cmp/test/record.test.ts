import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCmp } from "../src/cmp.ts";
import { reset, setGpc } from "./helpers.ts";

const now = Date.UTC(2026, 11, 6, 12);
function beacon() {
  const sent: Array<{ url: string; body: Record<string, unknown>; type: string }> = [];
  const fn = vi.fn((url: string, data: Blob) => { void data.text().then((t) => sent.push({ url, body: JSON.parse(t), type: data.type })); return true; });
  Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: fn });
  return { fn, sent, flush: () => new Promise((r) => setTimeout(r, 0)) };
}

describe("recordConsent", () => {
  beforeEach(reset);
  afterEach(() => { reset(); Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: undefined }); vi.unstubAllGlobals(); });

  it("sends nothing without an endpoint", () => {
    const b = beacon();
    createCmp({ region: "DE" }).acceptAll();
    expect(b.fn).not.toHaveBeenCalled();
  });

  it("posts the documented body as text/plain via sendBeacon", async () => {
    const b = beacon();
    document.cookie = "_archway_cid=cid-123; Path=/";
    const cmp = createCmp({ region: "US-CA", recordConsent: "https://shop.example/collect/consent", shop: "shop.myshopify.com", tenant: "t1", customerId: "gid://shopify/Customer/9", policyRevision: "2026-12", now: () => now });
    cmp.save({ analytics: true, marketing: false, preferences: true, saleOfData: false });
    await b.flush();
    expect(b.sent).toHaveLength(1);
    expect(b.sent[0]!.url).toBe("https://shop.example/collect/consent");
    expect(b.sent[0]!.type).toMatch(/^text\/plain/);
    const body = b.sent[0]!.body;
    expect(body).toEqual({
      schema: "archway.consent_record.v1",
      request_id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      occurred_at: "2026-12-06T12:00:00.000Z",
      shop: "shop.myshopify.com", tenant: "t1", client_id: "cid-123", customer_id: "gid://shopify/Customer/9",
      action: "custom", source: "banner",
      categories: { analytics: true, marketing: false, preferences: true, sale_of_data: false },
      choice: { analytics: true, marketing: false, preferences: true, sale_of_data: false },
      consent_scope: "analytics", region: "US-CA", region_rule: "us-ca", consent_model: "opt-out", policy_revision: "2026-12", gpc: false,
      library: { name: "@archwayai/cmp", version: "1.0.0" },
    });
  });

  it("records accept_all, reject_all, withdraw, a first GPC observation, and loads only when asked", async () => {
    const b = beacon();
    setGpc(true);
    const cmp = createCmp({ region: "DE", recordConsent: { endpoint: "/c", loads: true } });
    cmp.acceptAll(); cmp.rejectAll(); cmp.withdraw();
    await b.flush();
    expect(b.sent.map((s) => s.body.action)).toEqual(["gpc", "accept_all", "reject_all", "withdraw"]);
    expect(b.sent[1]!.body).toMatchObject({ gpc: true, consent_scope: "analytics", categories: { marketing: false, sale_of_data: false } });
    b.sent.length = 0;
    createCmp({ region: "DE", recordConsent: { endpoint: "/c", loads: true } });
    createCmp({ region: "DE", recordConsent: "/c" });
    await b.flush();
    expect(b.sent.map((s) => s.body.action)).toEqual(["load"]);
  });

  it("falls back to fetch keepalive and never throws", () => {
    Object.defineProperty(navigator, "sendBeacon", { configurable: true, value: () => { throw new Error("blocked"); } });
    const fetch = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetch);
    createCmp({ region: "DE", recordConsent: "/c" }).acceptAll();
    expect(fetch).toHaveBeenCalledWith("/c", expect.objectContaining({ method: "POST", keepalive: true, headers: { "content-type": "text/plain;charset=UTF-8" } }));
  });
});
