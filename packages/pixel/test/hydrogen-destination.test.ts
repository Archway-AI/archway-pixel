import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getShopifyScriptTags } from "@shopify/hydrogen";
import type { StorefrontAnalytics } from "@shopify/hydrogen";
import { createPixel, staticConsent } from "../src/index.ts";
import type { ArchwayEvent, Pixel } from "../src/index.ts";
import type { HydrogenBus } from "../src/hydrogen/index.ts";
import { archwayDestination } from "../src/hydrogen/index.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyAnalytics } from "../src/shopify/analytics.ts";
import type { ShopifyEvent } from "../src/shopify/types.ts";
import { Event } from "../src/spec/schema.ts";
import { cartOf, line, product } from "./support/hydrogen-payloads.ts";

const uuid = (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })();
type W = { Shopify?: { analytics?: StorefrontAnalytics; customerPrivacy?: unknown } };
const w = window as unknown as W;
let pixel: Pixel, analytics: ShopifyAnalytics, core: ArchwayEvent[], shopify: ShopifyEvent[], bus: StorefrontAnalytics, remove: (() => void) | undefined;

/** Shopify's own inline bus script, rendered by Hydrogen's `getShopifyScriptTags` and run on the page: the real thing, not a stand-in. */
function realBus(): StorefrontAnalytics {
  const tags = getShopifyScriptTags({ shop: { myshopifyDomain: "shop.myshopify.com", shopId: "1", storefrontId: "0" }, analytics: { channel: "headless" }, consent: { mode: "no-banner" } });
  w.Shopify = { customerPrivacy: { consentStatus: "loaded", analyticsProcessingAllowed: () => true, currentVisitorConsent: () => ({ analytics: "yes" }) } };
  const tag = tags.scripts.find((s) => s.attributes?.id === "shopify-analytics-bus")!;
  const el = document.createElement("script"); // the bus reads its config from the tag's own data attribute (document.currentScript)
  for (const [k, v] of Object.entries(tag.attributes ?? {})) if (typeof v === "string") el.setAttribute(k, v);
  const doc = new Proxy(document, { get: (t, k) => (k === "currentScript" ? el : typeof t[k as keyof Document] === "function" ? (t[k as keyof Document] as () => unknown).bind(t) : t[k as keyof Document]) });
  new Function("document", tag.innerHTML!)(doc);
  return w.Shopify.analytics!;
}

beforeEach(() => {
  delete w.Shopify;
  history.replaceState({}, "", "/");
  pixel = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", newId: uuid, flushMs: 60_000 });
  analytics = createShopifyAnalytics(pixel);
  core = []; shopify = [];
  pixel.subscribe("all_events", (e) => core.push(e));
  void analytics.subscribe("all_events", (e) => shopify.push(e));
  bus = realBus();
  remove = bus.addDestination(archwayDestination(pixel));
});
afterEach(() => { remove?.(); analytics.destroy(); pixel.destroy(); delete w.Shopify; });

// Payloads are typed as this package reads them; test/hydrogen-types.test.ts proves Hydrogen's own payload types fit them.
const publish: HydrogenBus["publish"] = (event, payload) => (bus.publish as (e: string, p?: unknown) => void)(event, payload);
const props = (e: ArchwayEvent | undefined) => (e as { properties: Record<string, unknown> }).properties;
const names = () => core.map((e) => e.event_name);

describe("archwayDestination on Hydrogen's own bus", () => {
  it("maps page_viewed to the page verb and every event to a valid core event", () => {
    publish("page_viewed", { url: "https://shop.example.com/" });
    publish("product_viewed", { products: [product] });
    publish("collection_viewed", { collection: { id: "gid://shopify/Collection/7", handle: "hats" } });
    publish("search_viewed", { searchTerm: "blue hat" });
    publish("cart_viewed", { cart: cartOf([line("l1", 2)], undefined, "39.98") });
    publish("cart_updated", { cart: cartOf([line("l1", 2)]), prevCart: cartOf([line("l1", 1)]) });
    expect(names()).toEqual(["page_view", "product_viewed", "product_list_viewed", "search_submitted", "cart_viewed", "cart_updated"]);
    for (const e of core) expect(() => Event.parse(e), e.event_name).not.toThrow();
    expect(core[0]!.type).toBe("page");
  });

  it("product_viewed: one event per product, price as minor units", () => {
    publish("product_viewed", { products: [product, { ...product, id: "gid://shopify/Product/2", price: { amount: "5.00", currencyCode: "USD" } }] });
    expect(core.map((e) => props(e))).toEqual([
      { currency: "USD", product: { product_id: "gid://shopify/Product/1", variant_id: "gid://shopify/ProductVariant/100", sku: "SKU-HAT", name: "Hat", brand: "Acme", category: "Headwear", variant: "Blue", price_minor: 1999, quantity: 1 } },
      expect.objectContaining({ currency: "USD", product: expect.objectContaining({ product_id: "gid://shopify/Product/2", price_minor: 500 }) }),
    ]);
  });

  it("collection_viewed is a product list of type collection; search_viewed is search_submitted", () => {
    publish("collection_viewed", { collection: { id: "gid://shopify/Collection/7", handle: "hats" } });
    publish("search_viewed", { searchTerm: "blue hat" });
    expect(props(core[0])).toEqual({ list_id: "gid://shopify/Collection/7", list_name: "hats", list_type: "collection", products: [] });
    expect(props(core[1])).toEqual({ query: "blue hat" });
  });

  it("a new cart line is product_added with its quantity; a quantity change is the delta; a removed line is product_removed", () => {
    const base = { eventTimestamp: Date.now() - 1000 };
    const before = cartOf([line("l1", 1)], "2026-12-06T10:00:00.000Z");
    const after = cartOf([line("l1", 3), line("l2", 1, { id: "gid://shopify/ProductVariant/200", product: { id: "gid://shopify/Product/2", title: "Scarf", vendor: "Acme" } })], "2026-12-06T10:05:00.000Z");
    publish("product_added_to_cart", { ...base, cart: after, prevCart: before, prevLine: line("l1", 1), currentLine: line("l1", 3) });
    publish("product_added_to_cart", { ...base, cart: after, prevCart: before, currentLine: after.lines.nodes![1]! });
    publish("product_removed_from_cart", { ...base, cart: before, prevCart: after, prevLine: line("l1", 3), currentLine: line("l1", 2) });
    publish("product_removed_from_cart", { ...base, cart: before, prevCart: after, prevLine: line("l9", 4) });
    expect(core.map((e) => [e.event_name, (props(e).product as { quantity: number }).quantity])).toEqual([["product_added", 2], ["product_added", 1], ["product_removed", 1], ["product_removed", 4]]);
    expect(props(core[0])).toMatchObject({ cart_id: "gid://shopify/Cart/c1", currency: "USD", operation_id: "gid://shopify/Cart/c1:2026-12-06T10:05:00.000Z:l1", product: { price_minor: 1999 } });
    for (const e of core) expect(() => Event.parse(e)).not.toThrow();
  });

  it("uses the bus event's own timestamp for cart events", () => {
    const t = Date.now() - 60_000;
    publish("product_added_to_cart", { eventTimestamp: t, cart: cartOf([line("l1", 1)]), prevCart: null, currentLine: line("l1", 1) });
    expect(core[0]!.occurred_at).toBe(new Date(t).toISOString());
  });

  it("the Shopify layer sees them as Shopify events: collection_viewed, product_added_to_cart with the delta", () => {
    publish("collection_viewed", { collection: { id: "gid://shopify/Collection/7", handle: "hats" } });
    publish("product_added_to_cart", { cart: cartOf([line("l1", 3)]), prevCart: cartOf([line("l1", 1)]), prevLine: line("l1", 1), currentLine: line("l1", 3) });
    publish("cart_updated", { cart: cartOf([line("l1", 3)]), prevCart: null });
    expect(shopify.map((e) => e.name)).toEqual(["collection_viewed", "product_added_to_cart", "cart_updated"]);
    expect(shopify[1]).toMatchObject({ data: { cartLine: { quantity: 2, merchandise: { price: { amount: 19.99, currencyCode: "USD" } } } } });
    expect(shopify[2]).toMatchObject({ customData: { quantity: 3, currency: "USD" } });
  });

  it("emits no minor-unit amount when Hydrogen gives no currency", () => {
    publish("product_viewed", { products: [{ ...product, price: { amount: "19.99" } }] });
    publish("product_added_to_cart", { cart: cartOf([]), prevCart: null, currentLine: line("l1", 1, { price: { amount: "19.99" } }) });
    expect(props(core[0])).toEqual({ product: expect.not.objectContaining({ price_minor: expect.anything() }) });
    expect(props(core[0])).not.toHaveProperty("currency");
    expect((props(core[1]).product as Record<string, unknown>).price_minor).toBe(1999); // this cart has a currency (USD): the line borrows it
  });

  it("skips what the spec cannot hold: an empty search, a cart without a currency, a line that did not grow", () => {
    publish("search_viewed", { searchTerm: "" });
    publish("cart_viewed", { cart: null });
    publish("product_added_to_cart", { cart: cartOf([line("l1", 1)]), prevCart: null, prevLine: line("l1", 2), currentLine: line("l1", 1) });
    publish("product_removed_from_cart", { cart: cartOf([line("l1", 3)]), prevCart: null, prevLine: line("l1", 1), currentLine: line("l1", 3) });
    expect(core).toEqual([]);
  });

  it("is idempotent: removing the destination stops it, and the same name can be added again", () => {
    publish("page_viewed", {});
    expect(names()).toEqual(["page_view"]);
    remove!();
    publish("page_viewed", {});
    expect(names()).toEqual(["page_view"]); // nothing new while it is removed
    core.length = 0;
    remove = bus.addDestination(archwayDestination(pixel));
    expect(names()).toEqual(["page_view"]); // the bus repeats nothing the destination saw: only the one it missed
    core.length = 0;
    publish("page_viewed", {});
    expect(names()).toEqual(["page_view"]);
  });

  it("starts its own pixel from a config and destroys it on cleanup", () => {
    remove!();
    const dest = archwayDestination({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
    expect(dest.pixel).toBeUndefined();
    remove = bus.addDestination(dest);
    expect(dest.pixel).toBeDefined();
    expect(dest.analytics).toBeDefined();
    remove();
    expect(dest.pixel).toBeUndefined();
  });
});
