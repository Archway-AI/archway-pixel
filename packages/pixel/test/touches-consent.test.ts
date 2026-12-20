import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, ConsentSnapshot, Pixel } from "../src/index.ts";
import { safePath } from "../src/identity.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyEvent } from "../src/shopify/types.ts";
import { checkout as checkoutFixture, hat } from "./support/shopify-fixtures.ts";

const T0 = 1_700_000_000_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = T0;
let sent: ArchwayEvent[] = [];
const yes: ConsentSnapshot = { decided: true, categories: ALL_CONSENT, source: "cmp" };
const noAnalytics: ConsentSnapshot = { decided: true, categories: { ...ALL_CONSENT, analytics: false, marketing: false }, source: "cmp" };
const noMarketing: ConsentSnapshot = { decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" };
const unknown: ConsentSnapshot = { decided: false, categories: { analytics: false, marketing: false, preferences: false, saleOfData: false }, source: "unknown" };
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const transport = async (_u: string, body: string) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok" as const; };
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport, newId: uuid, now: () => clock, consent: manualConsent(yes), ...over });
  pixels.push(p);
  return p;
};
/** A consent source that changes without telling anyone, as the cookie does when another tab saves, and counts its reads. */
const quiet = (start: ConsentSnapshot) => { const s = { snap: start, reads: 0, read() { s.reads++; return s.snap; }, subscribe: () => () => undefined }; return s; };
const at = (p: Pixel, url: string): ArchwayEvent => { history.replaceState({}, "", url); clock += 1000; return p.page(); };
const stored = () => JSON.parse(localStorage.getItem("archway_session") ?? "null");

beforeEach(() => { n = 0; clock = T0; sent = []; document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); localStorage.clear(); history.replaceState({}, "", "/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; vi.restoreAllMocks(); });

describe("a tab that stays visible", () => {
  it("acts on a withdrawal made elsewhere at its next event, with one read of the answer per event", async () => {
    const s = quiet(yes);
    const p = make({ consent: s });
    p.subscribe("all_events", () => undefined); p.subscribe("all_events", () => undefined);
    at(p, "/?ad_id=A&gclid=G1");
    const reads = s.reads;
    at(p, "/b?gclid=G1");
    expect(s.reads - reads).toBeLessThanOrEqual(1);
    s.snap = noAnalytics; // another tab withdrew; nothing told this one
    const e = at(p, "/c?gclid=G3");
    await p.flush();
    expect(p.pending).toBe(0);
    expect(sent.some((x) => x.event_id === e.event_id)).toBe(false);
    expect(localStorage.getItem("archway_session")).toBeNull();
  });

  it("marketing withdrawn elsewhere: the next event carries no click id", async () => {
    const s = quiet(yes);
    const p = make({ consent: s });
    at(p, "/?ad_id=A&gclid=G1");
    s.snap = noMarketing;
    const e = at(p, "/b");
    await p.flush();
    expect(e.context.click_ids).toBeUndefined();
    expect(sent.every((x) => x.context.click_ids === undefined)).toBe(true);
  });
});

describe("a subscriber that withdraws consent", () => {
  it("analytics: a later subscriber hears nothing more, a consent-exempt one still does", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    const first: string[] = [], second: string[] = [], exempt: string[] = [];
    p.subscribe("all_events", (e) => { first.push(e.event_id); consent.set(noAnalytics); });
    p.subscribe("all_events", (e) => second.push(e.event_id));
    p.subscribe("all_events", (e) => exempt.push(e.event_id), { consentExempt: true });
    at(p, "/");
    expect(first).toHaveLength(1);
    expect(second).toHaveLength(0);
    expect(exempt).toHaveLength(1);
  });

  it("marketing: a later subscriber gets the event without click ids", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    let heard: ArchwayEvent | undefined;
    p.subscribe("all_events", () => { consent.set(noMarketing); });
    p.subscribe("all_events", (e) => { heard = e; });
    at(p, "/?ad_id=A&gclid=GSECRET");
    expect(heard).toBeDefined();
    expect(heard!.context.click_ids).toBeUndefined();
  });

  it("a replay of held events stops when a callback withdraws analytics, in the core and in the Shopify layer", () => {
    const consent = manualConsent(unknown);
    const p = make({ consent });
    const a = createShopifyAnalytics(p);
    const coreHeard: string[] = [], shopHeard: string[] = [], shopLater: string[] = [];
    // The Shopify layer subscribed first, so its first callback withdraws before the core subscriber below is called. That subscriber waited for consent and must not hear the event.
    p.subscribe("all_events", (e) => { coreHeard.push(e.event_id); consent.set(noAnalytics); });
    void a.subscribe("all_events", (e) => { shopHeard.push((e as ShopifyEvent).id); consent.set(noAnalytics); });
    void a.subscribe("all_events", (e) => shopLater.push((e as ShopifyEvent).id));
    a.publish("product_viewed", { productVariant: hat });
    a.publish("product_viewed", { productVariant: hat });
    consent.set(yes);
    expect(shopHeard).toHaveLength(1);
    expect(shopLater).toHaveLength(0); // the first callback withdrew before this one
    expect(coreHeard).toHaveLength(0); // a core subscriber called after that withdrawal hears nothing either
    a.destroy();
  });

  it("a replay gives a later core subscriber nothing once an earlier one withdrew analytics", () => {
    const consent = manualConsent(unknown);
    const p = make({ consent });
    const first: string[] = [], later: string[] = [], exempt: string[] = [];
    p.subscribe("all_events", (e) => { first.push(e.event_id); consent.set(noAnalytics); });
    p.subscribe("all_events", (e) => later.push(e.event_id));
    p.subscribe("all_events", (e) => exempt.push(e.event_id), { consentExempt: true });
    p.page();
    p.page();
    consent.set(yes);
    expect(first).toHaveLength(1);
    expect(later).toHaveLength(0);
    expect(exempt.length).toBeGreaterThanOrEqual(2); // it heard each event when it happened
  });
});

describe("a Shopify checkout with no order id", () => {
  it("reaches a gated subscriber only while analytics is allowed, as the answer is now", () => {
    const s = quiet(yes);
    const p = make({ consent: s });
    const a = createShopifyAnalytics(p);
    const gated: string[] = [], exempt: string[] = [];
    void a.subscribe("checkout_completed", (e) => gated.push((e as ShopifyEvent).id));
    void a.subscribe("checkout_completed", (e) => exempt.push((e as ShopifyEvent).id), { consentExempt: true });
    a.publish("checkout_completed", { checkout: checkoutFixture });
    expect(gated).toHaveLength(1);
    s.snap = noAnalytics; // another tab withdrew; nothing told this one
    a.publish("checkout_completed", { checkout: checkoutFixture });
    expect(gated).toHaveLength(1);
    expect(exempt).toHaveLength(2);
    a.destroy();
  });
});

describe("a record that cannot be rewritten", () => {
  it("with analytics alone, the existing click-free record is kept", () => {
    const only: ConsentSnapshot = { decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" };
    const p = make({ consent: manualConsent(only) });
    at(p, "/?ad_id=A");
    const before = localStorage.getItem("archway_session");
    expect(before).toContain('"A"');
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    at(p, "/b?ad_id=B");
    expect(localStorage.getItem("archway_session")).toBe(before);
  });

  it("with a record that still holds click ids, it is removed", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=GSECRET");
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    consent.set(noMarketing);
    expect(localStorage.getItem("archway_session")).toBeNull();
  });
});

describe("a site with no consent manager", () => {
  it("collects, sends and keeps click ids as before", async () => {
    const p = make({ consent: staticConsent(true) });
    const heard: string[] = [];
    p.subscribe("all_events", (e) => heard.push(e.event_id));
    const a = at(p, "/?ad_id=A&gclid=G1");
    const b = at(p, "/next");
    await p.flush();
    expect(heard).toEqual([a.event_id, b.event_id]);
    expect(sent.map((e) => e.sequence)).toEqual([1, 2]);
    expect(sent[1]!.context.click_ids).toMatchObject({ gclid: "G1" });
    expect(stored().touches).toHaveLength(1);
  });
});

describe("the landing path of a touch", () => {
  it.each([
    ["/zh-Hant-TW/account/reset/1/SECRET", "/zh-Hant-TW/account"],
    ["/pt-BR/6789/checkouts/abc", "/pt-BR/6789/checkouts"],
    ["/es-419/cart/12345:1", "/es-419/cart"],
    ["/en/orders/9", "/en/orders"],
    ["/account/reset/1/SECRET", "/account"],
    ["/products/account-settings-kit", "/products/account-settings-kit"],
    ["/products/orders/cart", "/products/orders/cart"],
    ["/collections/account/all", "/collections/account/all"],
    ["/pages/cart/help", "/pages/cart/help"],
    ["/blogs/news/orders", "/blogs/news/orders"],
    ["/", "/"],
  ])("%s becomes %s", (path, kept) => { expect(safePath(path)).toBe(kept); });
});
