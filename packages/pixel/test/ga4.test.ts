import { describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, NO_CONSENT, staticConsent } from "../src/index.ts";
import { createDataLayerSource, ga4DataLayer, ga4Plugin, toGa4 } from "../src/ga4.ts";
import { createPluginBus } from "../src/plugins.ts";
import { Event } from "../src/spec/schema.ts";

const pixel = () => createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok" });
const hat = { product_id: "gid://shopify/Product/1", sku: "SKU1", name: "Hat", brand: "Acme", price_minor: 1999, quantity: 2 };

describe("GA4 names", () => {
  it("maps a purchase with decimals, transaction_id, tax and shipping, and value without shipping or tax", () => {
    const p = pixel();
    const e = p.track("purchase_observed", { conversion_key: "order:1001", order_id: "1001", currency: "USD", value_minor: 4500, subtotal_minor: 3998, tax_minor: 300, shipping_minor: 202, products: [hat] });
    expect(toGa4(e)).toEqual({ event: "purchase", params: { currency: "USD", value: 39.98, transaction_id: "1001", tax: 3, shipping: 2.02, items: [{ item_id: "SKU1", item_name: "Hat", item_brand: "Acme", price: 19.99, quantity: 2, index: 0 }] } });
    p.destroy();
  });

  it("uses zero-decimal currencies without scaling", () => {
    const p = pixel();
    const e = p.track("product_added", { product: { product_id: "p", price_minor: 1500, quantity: 1 }, currency: "JPY" });
    expect(toGa4(e)?.params).toMatchObject({ currency: "JPY", value: 1500 });
    p.destroy();
  });

  it("returns null for events GA4 has no name for, and maps page and lead events", () => {
    const p = pixel();
    expect(toGa4(p.identify("u"))).toBeNull();
    expect(toGa4(p.track("coupon_applied", { coupon: "X" }))).toBeNull();
    expect(toGa4(p.custom("custom_thing", {}))).toBeNull();
    expect(toGa4(p.custom("constructor", {}))).toBeNull();
    expect(toGa4(p.custom("toString", {}))).toBeNull();
    expect(toGa4(p.page())?.event).toBe("page_view");
    expect(toGa4(p.track("lead_submitted", { currency: "USD", value_minor: 500 }))).toEqual({ event: "generate_lead", params: { currency: "USD", value: 5 } });
    p.destroy();
  });

  it("pushes to dataLayer the GTM way: ecommerce null first, then the event with _archway_origin and event_id", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const off = ga4DataLayer(p, { push: (...a: unknown[]) => layer.push(...a) });
    const viewEv = p.track("product_viewed", { product: hat, currency: "USD" });
    const signUpEv = p.track("user_signed_up", { method: "email" });
    off();
    p.track("user_signed_up", {});
    expect(layer).toEqual([
      { ecommerce: null, _archway_origin: true },
      { event: "view_item", event_id: viewEv.event_id, _archway_origin: true, ecommerce: { currency: "USD", value: 39.98, items: [{ item_id: "SKU1", item_name: "Hat", item_brand: "Acme", price: 19.99, quantity: 2, index: 0 }] } },
      { event: "sign_up", event_id: signUpEv.event_id, _archway_origin: true, method: "email" },
    ]);
    p.destroy();
  });

  it("combines ga4DataLayer with createDataLayerSource without infinite recursion or same-layer echo", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const seen: string[] = [];
    p.subscribe("all_events", (e) => seen.push(e.event_name));

    const offOutbound = ga4DataLayer(p, layer);
    const stopSource = createDataLayerSource(p, layer);

    // Outbound Archway track pushes to layer with _archway_origin: true and is NOT re-ingested into an infinite loop.
    const searchEv = p.track("search_submitted", { query: "kettle" });
    const viewEv = p.track("product_viewed", { product: hat, currency: "USD" });
    expect(seen).toEqual(["search_submitted", "product_viewed"]);
    expect(layer).toEqual([
      { event: "search", event_id: searchEv.event_id, _archway_origin: true, search_term: "kettle" },
      { ecommerce: null, _archway_origin: true },
      { event: "view_item", event_id: viewEv.event_id, _archway_origin: true, ecommerce: { currency: "USD", value: 39.98, items: [{ item_id: "SKU1", item_name: "Hat", item_brand: "Acme", price: 19.99, quantity: 2, index: 0 }] } },
    ]);

    // Inbound GTM push on the same layer is ingested once and NOT echoed back into the same layer.
    const countBeforeInbound = layer.length;
    layer.push({ event: "search", search_term: "mug" });
    expect(seen).toEqual(["search_submitted", "product_viewed", "search_submitted"]);
    expect(layer).toHaveLength(countBeforeInbound + 1);

    stopSource();
    offOutbound();
    p.destroy();
  });

  it("supports 2-way GTM dataLayer ingestion with minor-unit conversion, no same-layer double-fire, and cross-layer forwarding", async () => {
    const layer: unknown[] = [];
    const mirrorLayer: unknown[] = [];
    const p = pixel();
    const seen: { name: string; properties: Record<string, unknown> }[] = [];
    p.subscribe("all_events", (e) => seen.push({ name: e.event_name, properties: e.properties as Record<string, unknown> }));

    const bus = createPluginBus(p);
    // Async before plugin ensures provenance survives structuredClone across async plugin phases.
    await bus.register({
      name: "async-noop",
      type: "before",
      isLoaded: () => true,
      async handle() {
        await Promise.resolve();
      },
    });
    await bus.register(ga4Plugin(layer));
    await bus.register({ ...ga4Plugin(mirrorLayer), name: "archway-ga4-mirror" });
    const stopSource = createDataLayerSource(p, layer);

    // Inbound GTM ecommerce purchase push -> normalized to purchase_observed with subtotal_minor + order total value_minor, and NOT echoed back to `layer`!
    layer.push({ event: "gtm.js" });
    layer.push({ event: "purchase", eventModel: { ignored: true } });
    layer.push({
      event: "purchase",
      ecommerce: {
        transaction_id: "ord_77",
        currency: "USD",
        value: 49.95,
        tax: 4.0,
        shipping: 5.95,
        items: [{ item_id: "SKU-1", item_name: "Mug", price: 20.0, quantity: 2 }],
      },
    });
    layer.push({ event: "search", search_term: "stoneware" });

    await bus.flush();
    expect(seen.map((s) => s.name)).toEqual(["purchase_observed", "search_submitted"]);
    // Purchase preserves GA4 value as subtotal_minor and adds tax + shipping into value_minor.
    expect(seen[0]?.properties).toMatchObject({
      order_id: "ord_77",
      currency: "USD",
      subtotal_minor: 4995,
      tax_minor: 400,
      shipping_minor: 595,
      value_minor: 5990,
    });

    // Inbound events MUST NOT be pushed back into the same layer (no GTM double-fire).
    const sameLayerEcho = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(sameLayerEcho).toHaveLength(0);

    // Inbound events DO still forward to a distinct outbound layer with _archway_origin: true.
    const mirrorOutbound = mirrorLayer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(mirrorOutbound).toHaveLength(3); // ecommerce:null + purchase + search

    // Direct Archway track DOES push outbound to `layer` with _archway_origin: true and does NOT loop back into `p`.
    p.track("search_submitted", { query: "teapot" });
    await bus.flush();
    expect(seen.map((s) => s.name)).toEqual(["purchase_observed", "search_submitted", "search_submitted"]);
    const outboundOnSameLayer = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(outboundOnSameLayer).toHaveLength(1);
    expect(outboundOnSameLayer[0]).toMatchObject({ event: "search", search_term: "teapot", _archway_origin: true });

    stopSource();
    await bus.destroy();
    p.destroy();
  });

  it("emits one canonical product event per item for multi-item GA4 view_item, add_to_cart, and remove_from_cart", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const seen: { name: string; productId: string; price?: number; qty?: number }[] = [];
    p.subscribe("all_events", (e) => {
      const prod = (e.properties as { product?: { product_id: string; price_minor?: number; quantity?: number } }).product;
      if (prod) seen.push({ name: e.event_name, productId: prod.product_id, price: prod.price_minor, qty: prod.quantity });
    });

    const stopSource = createDataLayerSource(p, layer);
    const twoItems = [
      { item_id: "SKU-A", item_name: "Cup", price: 12.5, quantity: 1 },
      { item_id: "SKU-B", item_name: "Saucer", price: 7.25, quantity: 2 },
    ];
    layer.push({ event: "view_item", ecommerce: { currency: "USD", items: twoItems } });
    layer.push({ event: "add_to_cart", ecommerce: { currency: "USD", items: twoItems } });
    layer.push({ event: "remove_from_cart", ecommerce: { currency: "USD", items: twoItems } });

    expect(seen).toEqual([
      { name: "product_viewed", productId: "SKU-A", price: 1250, qty: 1 },
      { name: "product_viewed", productId: "SKU-B", price: 725, qty: 2 },
      { name: "product_added", productId: "SKU-A", price: 1250, qty: 1 },
      { name: "product_added", productId: "SKU-B", price: 725, qty: 2 },
      { name: "product_removed", productId: "SKU-A", price: 1250, qty: 1 },
      { name: "product_removed", productId: "SKU-B", price: 725, qty: 2 },
    ]);

    stopSource();
    p.destroy();
  });

  it("preserves later-installed GTM dataLayer.push wrappers on cleanup while stopping ingestion", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const seen: string[] = [];
    const gtmSeen: unknown[] = [];
    p.subscribe("all_events", (e) => seen.push(e.event_name));

    const stopSource = createDataLayerSource(p, layer);

    // Simulate GTM wrapping dataLayer.push AFTER createDataLayerSource was installed.
    const prevPush = layer.push.bind(layer);
    const gtmPush = (...args: unknown[]) => {
      gtmSeen.push(...args);
      return prevPush(...args);
    };
    layer.push = gtmPush;

    layer.push({ event: "search", search_term: "before-stop" });
    expect(seen).toEqual(["search_submitted"]);
    expect(gtmSeen).toHaveLength(1);

    // Stopping Archway's source must keep gtmPush installed and stop ingesting into Archway.
    stopSource();
    expect(layer.push).toBe(gtmPush);

    const len = layer.push({ event: "search", search_term: "after-stop" });
    expect(len).toBe(2);
    expect(seen).toEqual(["search_submitted"]);
    expect(gtmSeen).toHaveLength(2);
    expect(layer).toHaveLength(2);

    p.destroy();
  });

  it("restores original dataLayer.push when createDataLayerSource still owns it", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const stopSource = createDataLayerSource(p, layer);
    expect(Object.hasOwn(layer, "push")).toBe(true);

    stopSource();
    expect(Object.hasOwn(layer, "push")).toBe(false);
    expect(layer.push).toBe(Array.prototype.push);

    p.destroy();
  });

  it("preserves inbound provenance across 2,100+ events queued behind an async before hook without eviction or schema pollution", async () => {
    const layer: unknown[] = [];
    const mirrorLayer: unknown[] = [];
    const p = pixel();
    const bus = createPluginBus(p);

    let releaseGate!: () => void;
    const gate = new Promise<void>((resolve) => { releaseGate = resolve; });

    await bus.register({
      name: "paused-before",
      type: "before",
      isLoaded: () => true,
      async handle() {
        await gate;
      },
    });
    // Replacing ctx.event with a shallow copy in enrichment must still retain origin provenance.
    await bus.register({
      name: "replace-enrichment",
      type: "enrichment",
      isLoaded: () => true,
      handle(ctx) {
        return { ...ctx, event: { ...ctx.event } };
      },
    });
    await bus.register(ga4Plugin(layer));
    await bus.register({ ...ga4Plugin(mirrorLayer), name: "archway-ga4-mirror" });

    const capturedEvents: unknown[] = [];
    p.subscribe("all_events", (e) => {
      if (capturedEvents.length === 0) capturedEvents.push(e);
    });

    const stopSource = createDataLayerSource(p, layer);

    const total = 2100;
    for (let i = 0; i < total; i += 1) {
      layer.push({ event: "search", search_term: `q-${i}` });
    }

    // Inbound event stays strictly schema-compliant with zero extra provenance properties.
    expect(() => Event.parse(capturedEvents[0])).not.toThrow();

    releaseGate();
    await bus.flush();

    // NONE of the 2,100 queued inbound events (including event #1!) may echo back to `layer`.
    const sameLayerEcho = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(sameLayerEcho).toHaveLength(0);

    // ALL 2,100 events still forward cleanly to a distinct outbound layer.
    expect(mirrorLayer).toHaveLength(total);
    expect(mirrorLayer[0]).toMatchObject({ event: "search", search_term: "q-0", _archway_origin: true });
    expect(mirrorLayer[total - 1]).toMatchObject({ event: "search", search_term: `q-${total - 1}`, _archway_origin: true });

    // Direct Archway track still pushes outbound to `layer`.
    p.track("search_submitted", { query: "direct-after-burst" });
    await bus.flush();
    const outboundOnSameLayer = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(outboundOnSameLayer).toHaveLength(1);
    expect(outboundOnSameLayer[0]).toMatchObject({ event: "search", search_term: "direct-after-burst", _archway_origin: true });

    stopSource();
    await bus.destroy();
    p.destroy();
  });

  it("retains inbound provenance across consent-unknown replay without echoing back to the source layer", () => {
    const layer: unknown[] = [];
    const consent = manualConsent({ decided: false, categories: NO_CONSENT, source: "unknown" });
    const p = createPixel({ collector: "/c", consent, transport: async () => "ok" });
    const seen: string[] = [];
    p.subscribe("all_events", (e) => seen.push(e.event_name));

    const offOutbound = ga4DataLayer(p, layer);
    const stopSource = createDataLayerSource(p, layer);

    layer.push({ event: "search", search_term: "held-before-consent" });
    expect(seen).toEqual([]);

    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    expect(seen).toEqual(["search_submitted", "consent_changed"]);
    const echoes = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    expect(echoes).toHaveLength(0);

    stopSource();
    offOutbound();
    p.destroy();
  });

  it("reactivates the same ga4Plugin instance when re-registered after deregister()", async () => {
    const layer: unknown[] = [];
    const p = pixel();
    const bus = createPluginBus(p);
    const plugin = ga4Plugin(layer);

    await bus.register(plugin);
    p.track("search_submitted", { query: "first" });
    await bus.flush();
    expect(layer).toHaveLength(1);
    expect(plugin.isLoaded()).toBe(true);

    await bus.deregister(plugin.name);
    expect(plugin.isLoaded()).toBe(false);
    p.track("search_submitted", { query: "while-unloaded" });
    await bus.flush();
    expect(layer).toHaveLength(1);

    // Re-registering the same instance invokes load() and restores active forwarding.
    await bus.register(plugin);
    expect(plugin.isLoaded()).toBe(true);
    p.track("search_submitted", { query: "after-reregister" });
    await bus.flush();
    expect(layer).toHaveLength(2);
    expect(layer[1]).toMatchObject({ event: "search", search_term: "after-reregister", _archway_origin: true });

    await bus.destroy();
    p.destroy();
  });

  it("computes value_minor from item totals when GA4 cart/checkout/purchase omits value, while preserving explicit zero", () => {
    const layer: unknown[] = [];
    const p = pixel();
    const seen: Array<{ name: string; properties: Record<string, unknown> }> = [];
    p.subscribe("all_events", (e) => seen.push({ name: e.event_name, properties: e.properties as Record<string, unknown> }));

    const stopSource = createDataLayerSource(p, layer);

    // 1. view_cart without value -> 2 * 12.50 = 2500 minor units.
    layer.push({
      event: "view_cart",
      ecommerce: {
        currency: "USD",
        items: [{ item_id: "SKU-1", item_name: "Mug", price: 12.5, quantity: 2 }],
      },
    });
    // 2. begin_checkout without value -> 12.50 + 7.25 * 2 = 2700 minor units.
    layer.push({
      event: "begin_checkout",
      ecommerce: {
        currency: "USD",
        items: [
          { item_id: "SKU-1", price: 12.5 },
          { item_id: "SKU-2", price: 7.25, quantity: 2 },
        ],
      },
    });
    // 3. purchase without value -> items total 2500 + tax 200 + shipping 500 = 3200 (subtotal_minor: 2500).
    layer.push({
      event: "purchase",
      ecommerce: {
        transaction_id: "ord_no_val",
        currency: "USD",
        tax: 2,
        shipping: 5,
        items: [{ item_id: "SKU-1", price: 12.5, quantity: 2 }],
      },
    });
    // 4. Explicit value: 0 overrides item total (e.g. 100% coupon).
    layer.push({
      event: "begin_checkout",
      ecommerce: {
        currency: "USD",
        value: 0,
        items: [{ item_id: "SKU-1", price: 12.5, quantity: 2 }],
      },
    });
    // 5. Neither value nor item prices -> falls back to 0.
    layer.push({
      event: "view_cart",
      ecommerce: {
        currency: "USD",
        items: [{ item_id: "SKU-NO-PRICE" }],
      },
    });

    expect(seen).toMatchObject([
      { name: "cart_viewed", properties: { currency: "USD", value_minor: 2500 } },
      { name: "checkout_started", properties: { currency: "USD", value_minor: 2700 } },
      { name: "purchase_observed", properties: { order_id: "ord_no_val", currency: "USD", subtotal_minor: 2500, tax_minor: 200, shipping_minor: 500, value_minor: 3200 } },
      { name: "checkout_started", properties: { currency: "USD", value_minor: 0 } },
      { name: "cart_viewed", properties: { currency: "USD", value_minor: 0 } },
    ]);

    stopSource();
    p.destroy();
  });

  it("does not misattribute re-entrant same-name pixel.track() emissions inside synchronous subscribers to the inbound dataLayer", async () => {
    const layer: unknown[] = [];
    const p = pixel();
    let triggeredReentrant = false;

    // Registered BEFORE ga4DataLayer and createPluginBus: synchronously emits another search_submitted while inbound search_submitted is active.
    p.subscribe("all_events", (e) => {
      if (!triggeredReentrant && e.event_name === "search_submitted" && (e.properties as { query?: string }).query === "from-gtm") {
        triggeredReentrant = true;
        p.track("search_submitted", { query: "reentrant-direct" });
      }
    });

    const bus = createPluginBus(p);
    await bus.register(ga4Plugin(layer));
    const stopSource = createDataLayerSource(p, layer);

    layer.push({ event: "search", search_term: "from-gtm" });
    await bus.flush();

    const outbound = layer.filter((x) => Boolean(x && typeof x === "object" && (x as Record<string, unknown>)._archway_origin === true));
    // Inbound "from-gtm" is suppressed, while re-entrant "reentrant-direct" with the same event_name IS forwarded!
    expect(outbound).toHaveLength(1);
    expect(outbound[0]).toMatchObject({ event: "search", search_term: "reentrant-direct", _archway_origin: true });

    stopSource();
    await bus.destroy();
    p.destroy();
  });
});
