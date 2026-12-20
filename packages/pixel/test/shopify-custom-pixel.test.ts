import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPixel, manualConsent } from "../src/index.ts";
import type { ConsentCategories, ConsentSnapshot, Pixel } from "../src/index.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyAnalytics } from "../src/shopify/analytics.ts";
import { permitted, runCustomPixel } from "../src/shopify/custom-pixel.ts";
import type { CustomPixelHandle } from "../src/shopify/custom-pixel.ts";
import { hat } from "./support/shopify-fixtures.ts";

const answer = (categories: Partial<ConsentCategories>, extra: Partial<ConsentSnapshot> = {}): ConsentSnapshot => ({
  decided: true, source: "cmp", categories: { analytics: false, marketing: false, preferences: false, saleOfData: false, ...categories }, ...extra,
});
const ALL = answer({ analytics: true, marketing: true, preferences: true, saleOfData: true });
type Layer = { dataLayer?: unknown[]; seen?: unknown[] };
const w = window as unknown as Layer;

let consent: ReturnType<typeof manualConsent>;
let pixel: Pixel;
let analytics: ShopifyAnalytics;
let handle: CustomPixelHandle | undefined;
beforeEach(() => {
  consent = manualConsent();
  pixel = createPixel({ collector: "/c", consent, transport: async () => "ok", flushMs: 60_000 });
  analytics = createShopifyAnalytics(pixel);
  w.dataLayer = [];
  w.seen = [];
});
afterEach(() => { handle?.stop(); analytics.destroy(); pixel.destroy(); delete w.dataLayer; delete w.seen; });

// The shape of Shopify's GTM tutorial pixel: it pushes each customer event to dataLayer.
const GTM = `
  window.dataLayer = window.dataLayer || [];
  analytics.subscribe('page_viewed', (event) => { window.dataLayer.push({ event: 'page_viewed', url: event.context.document.location.href }); });
  analytics.subscribe('product_viewed', (event) => { window.dataLayer.push({ event: 'product_viewed', title: event.data.productVariant.product.title, price: event.data.productVariant.price.amount }); });
  analytics.subscribe('all_custom_events', (event) => { window.dataLayer.push({ event: event.name, custom: event.customData }); });
`;

describe("a Shopify-style custom pixel", () => {
  it("receives the events it subscribed to, with Shopify's names and shapes", () => {
    consent.set(ALL);
    handle = runCustomPixel(GTM, { analytics });
    analytics.publish("page_viewed", {});
    analytics.publish("product_viewed", { productVariant: hat });
    analytics.publish("my_app:thing", { a: 1 });
    pixel.track("lead_submitted", { lead_type: "demo" });
    expect(w.dataLayer).toEqual([
      { event: "page_viewed", url: "http://localhost:3000/" },
      { event: "product_viewed", title: "Hat", price: 19.99 },
      { event: "my_app:thing", custom: { a: 1 } },
      { event: "lead_submitted", custom: { lead_type: "demo" } },
    ]);
  });

  it("gets init, browser, settings and api as globals, and a customerPrivacy subscription", async () => {
    consent.set(ALL);
    document.cookie = "seen_before=yes; Path=/";
    handle = runCustomPixel(`
      window.seen.push(init.context.document.location.pathname, init.customerPrivacy.marketingAllowed, settings.id, typeof api.analytics.subscribe);
      window.seen.push(await browser.cookie.get('seen_before'));
      await browser.localStorage.setItem('k', 1);
      window.seen.push(await browser.localStorage.getItem('k'));
      api.customerPrivacy.subscribe('visitorConsentCollected', (e) => window.seen.push(e.customerPrivacy.analyticsProcessingAllowed));
    `, { analytics, settings: { id: "s1" } });
    await new Promise((r) => setTimeout(r, 0));
    expect(w.seen).toEqual(["/", true, "s1", "function", "yes", "1"]);
    document.dispatchEvent(new CustomEvent("visitorConsentCollected"));
    expect(w.seen!.at(-1)).toBe(true);
  });

  it("can be a function that takes the api", () => {
    consent.set(ALL);
    handle = runCustomPixel(({ analytics: a }) => { void a.subscribe("page_viewed", (e) => w.seen!.push(e.name)); }, { analytics });
    analytics.publish("page_viewed", {});
    expect(w.seen).toEqual(["page_viewed"]);
  });

  it("stops receiving events after stop()", () => {
    consent.set(ALL);
    handle = runCustomPixel(GTM, { analytics });
    handle.stop();
    analytics.publish("page_viewed", {});
    expect(w.dataLayer).toEqual([]);
    expect(handle.running).toBe(false);
  });
});

describe("the permission model", () => {
  it("does not run the pixel, or deliver anything, until the visitor answers; then runs it and delivers", () => {
    handle = runCustomPixel(GTM, { analytics });
    analytics.publish("page_viewed", {});
    expect(handle.running).toBe(false);
    expect(w.dataLayer).toEqual([]);
    consent.set(ALL);
    analytics.publish("page_viewed", {});
    expect(handle.running).toBe(true);
    expect(w.dataLayer).toHaveLength(1);
  });

  it("starts the pixel on the consent change alone, with no event yet", () => {
    handle = runCustomPixel(`window.seen.push('started')`, { analytics });
    expect(w.seen).toEqual([]);
    consent.set(ALL);
    document.dispatchEvent(new CustomEvent("visitorConsentCollected"));
    expect(w.seen).toEqual(["started"]);
  });

  it("starts once, and hears a purchase once, when it finds a yes that another tab saved", () => {
    let saved = answer({});
    let told = saved;
    // As @archwayai/cmp does: a read that finds a change made by another tab announces it on the document at once, inside the read.
    const read = () => { if (told !== saved) { told = saved; document.dispatchEvent(new CustomEvent("archway:consent")); } return told; };
    const quiet = createPixel({ collector: "/c", consent: { read, subscribe: () => () => undefined }, transport: async () => "ok", flushMs: 60_000 });
    const layer = createShopifyAnalytics(quiet);
    try {
      saved = ALL; // the other tab saved; nothing told this one
      handle = runCustomPixel(`window.seen.push('started'); analytics.subscribe('checkout_completed', () => { window.seen.push('purchase'); });`, { analytics: layer });
      layer.publish("checkout_completed", { checkout: { order: { id: "1" } } } as never);
      expect(w.seen).toEqual(["started", "purchase"]);
    } finally { layer.destroy(); quiet.destroy(); }
  });

  it("by default needs analytics and marketing (an app pixel's defaults): an analytics-only visitor gets nothing", () => {
    consent.set(answer({ analytics: true, saleOfData: true }));
    handle = runCustomPixel(GTM, { analytics });
    analytics.publish("page_viewed", {});
    expect(handle.running).toBe(false);
    expect(w.dataLayer).toEqual([]);
  });

  it("a pixel that declares only analytics runs for an analytics-only visitor", () => {
    consent.set(answer({ analytics: true }));
    handle = runCustomPixel(GTM, { analytics, permissions: { marketing: false, saleOfData: "disabled" } });
    analytics.publish("page_viewed", {});
    expect(w.dataLayer).toHaveLength(1);
  });

  it("a pixel that needs preferences waits for preferences", () => {
    consent.set(answer({ analytics: true, marketing: true, saleOfData: true }));
    handle = runCustomPixel(GTM, { analytics, permissions: { preferences: true } });
    analytics.publish("page_viewed", {});
    expect(w.dataLayer).toEqual([]);
    consent.set(ALL);
    analytics.publish("page_viewed", {});
    expect(w.dataLayer).toHaveLength(1);
  });

  it("stops delivering when the visitor withdraws consent", () => {
    consent.set(ALL);
    handle = runCustomPixel(GTM, { analytics });
    analytics.publish("page_viewed", {});
    consent.set(answer({ analytics: true }));
    analytics.publish("page_viewed", {});
    expect(w.dataLayer).toHaveLength(1);
  });

  it("Global Privacy Control withholds a pixel that sells data, and not one with limited data use or none", () => {
    expect(permitted(answer({ analytics: true, marketing: true, saleOfData: true }, { gpc: true }))).toBe(false);
    expect(permitted(answer({ analytics: true, marketing: true, saleOfData: true }, { gpc: true }), { saleOfData: "ldu" })).toBe(true);
    expect(permitted(answer({ analytics: true, marketing: true, saleOfData: true }, { gpc: true }), { saleOfData: "disabled" })).toBe(true);
    expect(permitted(answer({ analytics: true, marketing: true, saleOfData: false }))).toBe(false);
  });

  it("a pixel that declares no purpose is strictly necessary and runs before any answer", () => {
    expect(permitted({ decided: false, source: "unknown", categories: { analytics: false, marketing: false, preferences: false, saleOfData: false } }, { analytics: false, marketing: false, preferences: false, saleOfData: "disabled" })).toBe(true);
    expect(permitted({ decided: false, source: "unknown", categories: { analytics: false, marketing: false, preferences: false, saleOfData: false } })).toBe(false);
  });
});
