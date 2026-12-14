import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayEvent, Pixel } from "../src/index.ts";
import { Event } from "../src/spec/schema.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyAnalytics } from "../src/shopify/analytics.ts";
import { REGISTRY } from "../src/shopify/registry.ts";
import type { ShopifyEvent } from "../src/shopify/types.ts";
import type { checkout} from "./support/shopify-fixtures.ts";
import { cart, completed, hat, PII } from "./support/shopify-fixtures.ts";

const uuid = (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })();
let pixel: Pixel;
let analytics: ShopifyAnalytics;
let core: ArchwayEvent[];
beforeEach(() => {
  history.replaceState({}, "", "/products/hat");
  pixel = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", newId: uuid, flushMs: 60_000 });
  analytics = createShopifyAnalytics(pixel);
  core = [];
  pixel.subscribe("all_events", (e) => core.push(e));
});
afterEach(() => { analytics.destroy(); pixel.destroy(); });

const collect = (name: string) => { const got: ShopifyEvent[] = []; void analytics.subscribe(name, (e) => got.push(e as ShopifyEvent)); return got; };

describe("publish", () => {
  it("a published standard event reaches its subscriber with the Shopify envelope and the payload as given", () => {
    const got = collect("product_viewed");
    analytics.publish("product_viewed", { productVariant: hat });
    expect(got).toHaveLength(1);
    const e = got[0]!;
    expect(e).toMatchObject({ name: "product_viewed", type: "standard", seq: 1, data: { productVariant: hat }, clientId: pixel.clientId });
    expect(e.id).toBe(core[0]!.event_id);
    expect(e.timestamp).toBe(core[0]!.occurred_at);
    expect(e.context.document.location).toMatchObject({ pathname: "/products/hat", href: "http://localhost:3000/products/hat" });
    expect(Object.keys(e.context)).toEqual(["document", "navigator", "window"]);
    expect(Object.keys(e.context.document.location).sort()).toEqual(["hash", "host", "hostname", "href", "origin", "pathname", "port", "protocol", "search"]);
  });

  it("makes one core event with a stable id, in the core spec", () => {
    analytics.publish("product_viewed", { productVariant: hat }, { id: "0f8fad5b-d9cb-469f-a165-70867728950e" });
    expect(core).toHaveLength(1);
    expect(core[0]).toMatchObject({ type: "track", event_name: "product_viewed", event_id: "0f8fad5b-d9cb-469f-a165-70867728950e", properties: { currency: "USD", product: { price_minor: 1999 } } });
    expect(() => Event.parse(core[0])).not.toThrow();
  });

  it("page_viewed uses the page verb", () => {
    const got = collect("page_viewed");
    analytics.publish("page_viewed", {});
    expect(core[0]).toMatchObject({ type: "page", event_name: "page_view" });
    expect(got).toHaveLength(1);
  });

  it("delivers exactly once to a named, an all_events and an all_standard_events subscriber, and to all_custom_events only for custom events", () => {
    const named = collect("product_viewed"), all = collect("all_events"), standard = collect("all_standard_events"), custom = collect("all_custom_events");
    analytics.publish("product_viewed", { productVariant: hat });
    expect([named.length, all.length, standard.length, custom.length]).toEqual([1, 1, 1, 0]);
    analytics.publish("my_app:thing", { a: 1 });
    expect([named.length, all.length, standard.length, custom.length]).toEqual([1, 2, 1, 1]);
  });

  it("is exactly-once when a subscriber publishes another event from inside its callback", () => {
    const order: string[] = [];
    void analytics.subscribe("page_viewed", () => { order.push("page"); analytics.publish("my_app:follow_up", { n: 1 }); });
    void analytics.subscribe("all_events", (e) => order.push(`all:${e.name}`));
    analytics.publish("page_viewed", {});
    expect(order.sort()).toEqual(["all:my_app:follow_up", "all:page_viewed", "page"]);
    expect(core.map((e) => e.event_name).sort()).toEqual(["my_app:follow_up", "page_view"]); // each made once
  });

  it("keeps a checkout's personal data for the page's subscribers and out of the core event", () => {
    const got = collect("checkout_completed");
    analytics.publish("checkout_completed", { checkout: completed });
    expect((got[0] as { data: { checkout: typeof completed } }).data.checkout.email).toBe("ada@example.com");
    expect(core[0]).toMatchObject({ event_name: "purchase_observed", properties: { conversion_key: "order:5551234567", order_id: "5551234567", value_minor: 4978 } });
    for (const p of PII) expect(JSON.stringify(core[0])).not.toContain(p);
  });

  it("a custom event keeps its name and customData, and is a custom core event", () => {
    const got = collect("my_app:thing");
    analytics.publish("my_app:thing", { a: 1 });
    expect(got[0]).toMatchObject({ name: "my_app:thing", customData: { a: 1 }, clientId: pixel.clientId });
    expect("type" in got[0]!).toBe(false);
    expect(core[0]).toMatchObject({ type: "track", event_name: "my_app:thing", properties: { a: 1 } });
  });

  it("a payload that cannot become a core event still reaches the page's subscribers and is not collected", () => {
    const got = collect("all_events");
    analytics.publish("product_added_to_cart", { cartLine: null });
    analytics.publish("cart_viewed", { cart: null });
    expect(got.map((e) => e.name)).toEqual(["product_added_to_cart", "cart_viewed"]);
    expect(core).toHaveLength(0);
    expect(pixel.pending).toBe(0);
    analytics.publish("cart_viewed", { cart });
    expect(core).toHaveLength(1);
  });

  it("a name the core refuses (server-only) still reaches subscribers", () => {
    const got = collect("refund_issued");
    expect(() => analytics.publish("refund_issued", { id: 1 })).not.toThrow();
    expect(got).toHaveLength(1);
    expect(core).toHaveLength(0);
  });

  it("can refuse standard events, as Shopify's own publish does", () => {
    const strict = createShopifyAnalytics(pixel, { publishStandard: false });
    const got: ShopifyEvent[] = [];
    void strict.subscribe("all_events", (e) => got.push(e));
    strict.publish("product_viewed", { productVariant: hat });
    strict.publish("my_app:ok", {});
    expect(got.map((e) => e.name)).toEqual(["my_app:ok"]);
    strict.destroy();
  });

  it("subscribe returns a promise of undefined", async () => {
    await expect(analytics.subscribe("page_viewed", () => {})).resolves.toBeUndefined();
  });

  it("stops delivering after destroy", () => {
    const got = collect("all_events");
    analytics.destroy();
    pixel.custom("custom", {});
    expect(got).toHaveLength(0);
  });
});

describe("events that begin in the core", () => {
  it("product_added becomes product_added_to_cart with the unit price and quantity", () => {
    const got = collect("product_added_to_cart");
    pixel.track("product_added", { currency: "USD", product: { product_id: "gid://shopify/Product/1", variant_id: "gid://shopify/ProductVariant/100", name: "Hat", price_minor: 1999, quantity: 2 } });
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ type: "standard", data: { cartLine: { quantity: 2, merchandise: { price: { amount: 19.99, currencyCode: "USD" } }, cost: { totalAmount: { amount: 39.98 } } } } });
  });

  it("page, product list of a collection and purchase_observed become their Shopify names", () => {
    const got = collect("all_events");
    pixel.page();
    pixel.track("product_list_viewed", { list_id: "c1", list_name: "Hats", list_type: "collection", products: [{ product_id: "p1" }] });
    pixel.track("purchase_observed", { conversion_key: "order:7", order_id: "7", currency: "USD", value_minor: 100, products: [{ product_id: "p1", quantity: 1 }] });
    expect(got.map((e) => e.name)).toEqual(["page_viewed", "collection_viewed", "checkout_completed"]);
  });

  it("core events with no Shopify standard equivalent arrive as custom events with their properties", () => {
    const custom = collect("all_custom_events"), named = collect("lead_submitted");
    pixel.track("lead_submitted", { lead_type: "demo", currency: "USD", value_minor: 500 });
    pixel.track("coupon_applied", { coupon: "X" });
    pixel.track("product_list_viewed", { list_type: "search", products: [] });
    pixel.track("video_started", { video_id: "v1" });
    expect(custom.map((e) => e.name)).toEqual(["lead_submitted", "coupon_applied", "product_list_viewed", "video_started"]);
    expect(named[0]).toMatchObject({ customData: { lead_type: "demo", value_minor: 500 } });
  });

  it("identify, alias, group and consent events are not customer events", () => {
    const got = collect("all_events");
    pixel.identify("u1");
    pixel.alias("u2");
    pixel.group("g");
    expect(got).toHaveLength(0);
  });

  it("cart_viewed from the core uses the cart's currency", () => {
    const got = collect("cart_viewed");
    pixel.track("cart_viewed", { cart_id: "c1", currency: "EUR", value_minor: 1234, products: [] });
    expect(got[0]).toMatchObject({ data: { cart: { id: "c1", cost: { totalAmount: { amount: 12.34, currencyCode: "EUR" } }, totalQuantity: 0 } } });
  });

  it("a checkout started in the core carries what the core knows and no personal data", () => {
    const got = collect("checkout_started");
    pixel.track("checkout_started", { currency: "USD", value_minor: 100, products: [] });
    const co = (got[0] as { data: { checkout: typeof checkout } }).data.checkout;
    expect(co).toMatchObject({ currencyCode: "USD", email: null, phone: null, shippingAddress: null, totalPrice: { amount: 1, currencyCode: "USD" } });
  });

  it("delivers custom events whose names match Object.prototype keys cleanly", () => {
    const custom = collect("all_custom_events");
    pixel.custom("constructor", { ok: 1 });
    pixel.custom("toString", { ok: 2 });
    expect(custom.map((e) => e.name)).toEqual(["constructor", "toString"]);
  });

  it("delivers screen() events through Shopify analytics as screen_view custom events", () => {
    const byName = collect("screen_view");
    const all = collect("all_events");
    pixel.screen({ name: "Inbox", category: "Account" });
    expect(byName).toHaveLength(1);
    expect(byName[0]).toMatchObject({ name: "screen_view", customData: { name: "Inbox", category: "Account" } });
    expect(all.map((e) => e.name)).toContain("screen_view");
  });
});

describe("lazy translation when no Shopify subscribers exist", () => {
  afterEach(() => { vi.restoreAllMocks(); });

  it("skips pixelContext() and fromCore() translation when no Shopify subscribers are registered", () => {
    const fromCoreSpy = vi.spyOn(REGISTRY.product_viewed, "fromCore");
    const charsetSpy = vi.spyOn(document, "characterSet", "get").mockReturnValue("UTF-8");

    analytics.publish("page_viewed", {});
    analytics.publish("product_viewed", { productVariant: hat });
    analytics.publish("cart_viewed", { cart: null }); // non-core fallback also skips pixelContext when 0 subscribers
    pixel.track("product_viewed", { product: { product_id: "p1", price_minor: 1999 }, currency: "USD" });

    expect(core.map((e) => e.event_name)).toEqual(["page_view", "product_viewed", "product_viewed"]);
    expect(fromCoreSpy).not.toHaveBeenCalled();
    expect(charsetSpy).not.toHaveBeenCalled();

    // Once a subscriber registers, translation resumes normally.
    const got = collect("product_viewed");
    pixel.track("product_viewed", { product: { product_id: "p2", price_minor: 2499 }, currency: "USD" });
    expect(got).toHaveLength(1);
    expect(fromCoreSpy).toHaveBeenCalledTimes(1);
    expect(charsetSpy).toHaveBeenCalledTimes(1);
  });

  it("preserves capture-time page context and raw payload when a gated subscriber registers before consent is granted", () => {
    const consent = manualConsent();
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok", newId: uuid, flushMs: 60_000 });
    const a = createShopifyAnalytics(p);
    try {
      const fromCoreSpy = vi.spyOn(REGISTRY.product_viewed, "fromCore");
      history.replaceState({}, "", "/products/original-hat");
      a.publish("product_viewed", { productVariant: hat });
      a.publish("my_app:score", 7);

      // Navigate before late subscriber registers and consent is granted
      history.replaceState({}, "", "/cart");
      const heard: ShopifyEvent[] = [];
      void a.subscribe("all_events", (e) => heard.push(e));
      consent.set({ decided: true, source: "cmp", categories: ALL_CONSENT });

      expect(heard).toHaveLength(2);
      expect(heard[0]).toMatchObject({ name: "product_viewed", type: "standard", data: { productVariant: hat } });
      expect(heard[0]!.context.document.location.pathname).toBe("/products/original-hat");
      expect(heard[1]).toMatchObject({ name: "my_app:score", customData: 7 });
      expect(heard[1]!.context.document.location.pathname).toBe("/products/original-hat");
      expect(fromCoreSpy).not.toHaveBeenCalled();
    } finally {
      a.destroy();
      p.destroy();
    }
  });
});
