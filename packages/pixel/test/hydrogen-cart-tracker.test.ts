// Hydrogen's own cart tracker (`useCartAnalytics` calls it) publishes to `window.Shopify.analytics`. This runs the real function against the bus this package
// installs, and against `archwayDestination`: the storefront's cart events must arrive as core events with no Shopify script on the page.
import { trackCartAnalytics as realTrack } from "@shopify/hydrogen";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createPixel, staticConsent } from "../src/index.ts";
import type { ArchwayEvent, Pixel } from "../src/index.ts";
import { archwayDestination, installAnalyticsBus } from "../src/hydrogen/index.ts";
import type { InstalledBus } from "../src/hydrogen/index.ts";

type W = { Shopify?: { analytics?: unknown; currency?: { active?: string } } };
const w = window as unknown as W;
type Listener = (s: unknown) => void;
// The fake stores below carry just what the tracker reads; the cast is the only place they are widened to the real store type.
const trackCartAnalytics = (store: unknown) => realTrack(store as Parameters<typeof realTrack>[0]);
const makeStore = (initial: unknown) => {
  let state = initial; const ls = new Set<Listener>();
  return { getState: () => state as never, subscribe: (l: Listener) => { ls.add(l); return () => { ls.delete(l); }; }, set: (s: unknown) => { state = s; for (const l of ls) l(s); } };
};
const pending = { cost: false, lines: new Set(), discountCodes: new Set(), note: false, attributes: false };
const node = (id: string, quantity: number) => ({ id, quantity, cost: { amountPerQuantity: { amount: "19.99", currencyCode: "USD" } }, merchandise: { id: "gid://shopify/ProductVariant/100", title: "Blue", sku: "SKU-HAT", product: { id: "gid://shopify/Product/1", title: "Hat", vendor: "Acme", productType: "Headwear", handle: "hat" } } });
const cartState = (updatedAt: string, lines: ReturnType<typeof node>[]) => ({ data: { id: "gid://shopify/Cart/c1", updatedAt, cost: { totalAmount: { amount: "39.98", currencyCode: "USD" } }, lines: { nodes: lines }, totalQuantity: lines.length }, pending, revalidating: false });

let pixel: Pixel, core: ArchwayEvent[], bus: InstalledBus, stop: (() => void) | undefined, off: (() => void) | undefined;
beforeEach(() => {
  delete w.Shopify; localStorage.clear();
  pixel = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", flushMs: 60_000 });
  core = []; pixel.subscribe("all_events", (e) => core.push(e));
  bus = installAnalyticsBus({ consent: staticConsent(true), shop: { channel: "headless", shopId: "1" }, pixel });
  off = bus.bus.addDestination(archwayDestination(pixel));
});
afterEach(() => { stop?.(); off?.(); bus.destroy(); pixel.destroy(); delete w.Shopify; });

describe("Hydrogen's trackCartAnalytics on the installed bus", () => {
  it("finds the bus and publishes cart_updated plus the line events, which reach the core", () => {
    const store = makeStore(cartState("2026-12-06T10:00:00.000Z", [node("l1", 1)]));
    stop = trackCartAnalytics(store);
    store.set(cartState("2026-12-06T10:01:00.000Z", [node("l1", 3), node("l2", 1)]));
    expect(core.map((e) => e.event_name)).toEqual(["cart_updated", "product_added", "product_added"]);
    expect(core.slice(1).map((e) => (e as unknown as { properties: { product: { quantity: number } } }).properties.product.quantity)).toEqual([2, 1]);
    store.set(cartState("2026-12-06T10:02:00.000Z", [node("l1", 3)]));
    expect(core.at(-1)).toMatchObject({ event_name: "product_removed", properties: { product: { quantity: 1 } } });
    expect(w.Shopify!.currency?.active).toBe("USD");
  });

  it("throws, as it does today, when no bus exists: the bus must be installed first", () => {
    bus.destroy();
    expect(() => trackCartAnalytics(makeStore(cartState("2026-12-06T10:00:00.000Z", [])))).toThrow(/analytics bus is not available/);
  });
});
