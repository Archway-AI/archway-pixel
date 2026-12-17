import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, Pixel } from "../src/index.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyEvent } from "../src/shopify/types.ts";
import { hat } from "./support/shopify-fixtures.ts";

const T0 = 1_700_000_000_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = T0;
let sent: ArchwayEvent[] = [];
const yes = { decided: true, categories: ALL_CONSENT, source: "cmp" } as const;
const noMarketing = { decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" } as const;
const unknown = { decided: false, categories: { analytics: false, marketing: false, preferences: false, saleOfData: false }, source: "unknown" } as const;
const noAnalytics = { decided: true, categories: { ...ALL_CONSENT, analytics: false, marketing: false }, source: "cmp" } as const;
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const transport = async (_u: string, body: string) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok" as const; };
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport, newId: uuid, now: () => clock, consent: manualConsent(yes), ...over });
  pixels.push(p);
  return p;
};
const at = (p: Pixel, url: string): ArchwayEvent => { history.replaceState({}, "", url); clock += 1000; return p.page(); };
const stored = () => JSON.parse(localStorage.getItem("archway_session") ?? "null");
const record = (touches: object[], extra: object = {}) => localStorage.setItem("archway_session", JSON.stringify({ id: "s-live", last: clock, seq: 0, clickIds: {}, touches, ...extra }));
const stub = (id: string, ad: string, click_ids: object = {}) => ({ id, sid: "s-live", at: new Date(clock).toISOString(), landing_path: "/", referrer_origin: null, campaign: { ad_id: ad }, click_ids });
const pairs = () => stored().touches.map((t: { campaign: { ad_id?: string }; click_ids: { gclid?: string } }) => [t.campaign.ad_id, t.click_ids.gclid]);

beforeEach(() => { n = 0; clock = T0; sent = []; document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); localStorage.clear(); history.replaceState({}, "", "/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; vi.restoreAllMocks(); });

describe("an answer that becomes unknown", () => {
  it("nothing new is stored or sent while it is unknown; the record is left, and queued events are held", async () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    const first = at(p, "/?ad_id=A&gclid=G1");
    const before = localStorage.getItem("archway_session");
    consent.set(unknown);
    const write = vi.spyOn(Storage.prototype, "setItem");
    at(p, "/new?ad_id=Z&gclid=GZ");
    await p.flush();
    expect(write).not.toHaveBeenCalled();
    expect(localStorage.getItem("archway_session")).toBe(before);
    expect(sent).toHaveLength(0);
    expect(p.pending).toBeGreaterThan(0);
    write.mockRestore();
    consent.set(yes);
    await p.flush();
    expect(sent.some((e) => e.event_id === first.event_id)).toBe(true);
    expect(localStorage.getItem("archway_session")).toContain("Z");
    const seq = sent.map((e) => e.sequence);
    expect(new Set(seq).size).toBe(seq.length);
  });
});

describe("a record that cannot be rewritten", () => {
  it("is removed, so a withdrawn click id never comes back", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=GSECRET");
    expect(localStorage.getItem("archway_session")).toContain("GSECRET");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    consent.set(noMarketing);
    expect(localStorage.getItem("archway_session") ?? "").not.toContain("GSECRET");
    vi.restoreAllMocks();
    const reopened = make({ consent: manualConsent(yes) });
    const e = at(reopened, "/plain");
    expect(e.context.click_ids?.gclid).toBeUndefined();
  });
});

describe("consent changed by a subscriber while an event is captured", () => {
  it("marketing withdrawn: the queued event carries no click id", async () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    let once = true;
    p.subscribe("all_events", () => { if (once) { once = false; consent.set(noMarketing); } });
    const e = at(p, "/?ad_id=A&gclid=GWITHDRAWN");
    await p.flush();
    const got = sent.find((x) => x.event_id === e.event_id)!;
    expect(got.context.click_ids?.gclid).toBeUndefined();
  });

  it("analytics withdrawn: the event is not queued", async () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    let once = true;
    p.subscribe("all_events", () => { if (once) { once = false; consent.set(noAnalytics); } });
    at(p, "/?ad_id=A");
    await p.flush();
    expect(sent).toHaveLength(0);
    expect(p.pending).toBe(0);
  });
});

describe("a landing path that can carry a secret", () => {
  it.each([
    ["/account/reset/123/reset-token", "/account"],
    ["/en-us/account/orders/9", "/en-us/account"],
    ["/6789/checkouts/abc123", "/6789/checkouts"],
    ["/en-us/6789/checkouts/abc123/thank-you", "/en-us/6789/checkouts"],
    ["/orders/f00dfeed", "/orders"],
    ["/cart/12345:1", "/cart"],
    ["/products/hat", "/products/hat"],
    ["/accounting/tips", "/accounting/tips"],
  ])("%s is kept as %s", (path, kept) => {
    const p = make();
    const e = at(p, path);
    expect(e.context.touch!.landing_path).toBe(kept);
    expect(e.context.page_path).toBe(kept); // the event's page path is cut by the same rule
    expect(p.touches[0]!.landing_path).toBe(kept);
    expect(localStorage.getItem("archway_session")).not.toContain("token");
    const later = at(p, "/cart");
    expect(later.context.touch!.landing_path).toBe(kept);
  });

  it("an old stored record is read with the same rule", () => {
    record([{ ...stub("t", "A"), landing_path: "/account/reset/1/tok-secret" }]);
    const p = make();
    const e = at(p, "/");
    expect(e.context.touch!.landing_path).toBe("/account");
    expect(localStorage.getItem("archway_session")).not.toContain("tok-secret");
  });
});

describe("the touch a page made", () => {
  it("a click id denied on another URL is not put on the first one when marketing returns", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=G1");
    consent.set(noMarketing);
    at(p, "/b?gclid=G2"); // a single-page app moves on; marketing is denied, so no touch is made and no click id is read
    consent.set(yes);
    at(p, "/b?gclid=G2");
    expect(pairs()).toEqual([["A", undefined], [undefined, "G2"]]);
  });
});

describe("a late yes", () => {
  it("click ids join the session set only from touches the replay inserted", () => {
    record([stub("t-a", "A", { gclid: "G1" }), stub("t-b", "B", { gclid: "G2" })], { clickIds: { gclid: "G2" } });
    const consent = manualConsent();
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=G1"); // the stored session already has this touch, and B is the current one
    consent.set(yes);
    expect(stored().clickIds.gclid).toBe("G2");
    expect(p.touches.map((t) => t.campaign.ad_id)).toEqual(["B", "A"]);
  });
});

describe("one event id, one set of values", () => {
  it("a replayed Shopify event has the sequence and client id the core event has", () => {
    record([stub("t-a", "A")], { seq: 3 });
    const consent = manualConsent();
    const p = make({ consent });
    const a = createShopifyAnalytics(p);
    const core: ArchwayEvent[] = [];
    p.subscribe("all_events", (e) => core.push(e));
    const early: ShopifyEvent[] = [], late: ShopifyEvent[] = [];
    void a.subscribe("all_events", (e) => early.push(e as ShopifyEvent), { consentExempt: true });
    void a.subscribe("all_events", (e) => late.push(e as ShopifyEvent));
    a.publish("product_viewed", { productVariant: hat });
    document.cookie = "_archway_cid=00000000-0000-4000-8000-cccccccccccc; Path=/";
    consent.set(yes);
    const standard = (list: ShopifyEvent[]) => list.find((e) => e.name === "product_viewed")! as ShopifyEvent & { seq: number };
    const moved = core.find((e) => e.event_name === "product_viewed")!;
    expect(moved.sequence).toBe(4);
    expect(standard(late).id).toBe(moved.event_id);
    expect(standard(late).seq).toBe(moved.sequence);
    expect(standard(late).clientId).toBe(moved.identity.instance_id);
    expect(standard(early).seq).toBe(1); // the listener that needed no consent heard the temporary values
    a.destroy();
  });
});
