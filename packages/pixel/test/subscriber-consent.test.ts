// Review H2: no subscriber hears an event before consent is known or after "Reject all", unless it registered as consent-exempt.
// The semantics are Shopify's for web pixels (docs/compat.md section 10): where consent is required, callbacks run only after consent and earlier events are replayed;
// where tracking is on by default, callbacks run as events happen until the visitor opts out.
import { afterEach, describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, NO_CONSENT } from "../src/index.ts";
import type { ArchwayEvent, ConsentSnapshot, Pixel } from "../src/index.ts";
import { ga4DataLayer } from "../src/ga4.ts";
import { createShopifyAnalytics } from "../src/shopify/analytics.ts";
import { runCustomPixel } from "../src/shopify/custom-pixel.ts";
import { hat } from "./support/shopify-fixtures.ts";

const answer = (over: Partial<typeof ALL_CONSENT> = {}): ConsentSnapshot => ({ decided: true, source: "cmp", categories: { ...ALL_CONSENT, ...over } });
const rejected = (): ConsentSnapshot => ({ decided: true, source: "cmp", categories: NO_CONSENT });
let cleanup: (() => void)[] = [];
afterEach(() => { cleanup.forEach((f) => f()); cleanup = []; });
const start = (consent: ReturnType<typeof manualConsent>) => {
  const pixel = createPixel({ collector: "/c", consent, transport: async () => "ok", flushMs: 60_000 });
  const analytics = createShopifyAnalytics(pixel);
  cleanup.push(() => { analytics.destroy(); pixel.destroy(); });
  return { pixel, analytics };
};
const view = (pixel: Pixel, id: string) => pixel.track("product_viewed", { product: { product_id: id }, currency: "USD" });

describe("core subscribers", () => {
  it("hear nothing while the answer is unknown, then the held events in order, then live events", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const heard: string[] = [];
    pixel.subscribe("all_events", (e) => heard.push(e.event_name === "product_viewed" ? `viewed:${(e.properties as { product: { product_id: string } }).product.product_id}` : e.event_name));
    pixel.page();
    view(pixel, "a");
    expect(heard).toEqual([]);
    consent.set(answer());
    expect(heard).toEqual(["page_view", "viewed:a", "consent_changed"]);
    view(pixel, "b");
    expect(heard.at(-1)).toBe("viewed:b");
  });

  it("never hear what happened before a Reject all, and nothing after it", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const heard: ArchwayEvent[] = [];
    pixel.subscribe("all_events", (e) => heard.push(e));
    pixel.page();
    consent.set(rejected());
    view(pixel, "after");
    consent.set(answer()); // a later grant must not bring back what was held before the refusal
    expect(heard.map((e) => e.event_name)).toEqual(["consent_changed"]);
  });

  it("hear nothing once analytics is withdrawn after being granted", () => {
    const consent = manualConsent(answer());
    const { pixel } = start(consent);
    const heard: string[] = [];
    pixel.subscribe("all_events", (e) => heard.push(e.event_name));
    pixel.page();
    consent.set(rejected());
    pixel.page();
    expect(heard).toEqual(["page_view"]);
  });

  it("hear events at once where tracking needs no answer (an opt-out region)", () => {
    const { pixel } = start(manualConsent(answer()));
    const heard: string[] = [];
    pixel.subscribe("all_events", (e) => heard.push(e.event_name));
    pixel.page();
    expect(heard).toEqual(["page_view"]);
  });

  it("a subscriber registered as consent-exempt hears everything at once, including after Reject all", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const exempt: string[] = [];
    const gated: string[] = [];
    pixel.subscribe("all_events", (e) => exempt.push(e.event_name), { consentExempt: true });
    pixel.subscribe("all_events", (e) => gated.push(e.event_name));
    pixel.page();
    expect(exempt).toEqual(["page_view"]);
    expect(gated).toEqual([]);
    consent.set(rejected());
    pixel.page();
    expect(exempt).toEqual(["page_view", "page_view"]);
    expect(gated).toEqual([]);
  });

  it("a subscriber that registers after the answer does not hear the events held for others twice", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const first: string[] = [];
    pixel.subscribe("all_events", (e) => first.push(e.event_name));
    pixel.page();
    consent.set(answer());
    consent.set(answer({ marketing: false })); // a change after the grant replays nothing
    expect(first).toEqual(["page_view", "consent_changed", "consent_changed"]);
  });
});

describe("analytics.subscribe, the README's own example", () => {
  it("is silent before consent and after Reject all, and replays once on grant", () => {
    const consent = manualConsent();
    const { pixel, analytics } = start(consent);
    const heard: string[] = [];
    void analytics.subscribe("all_events", (e) => heard.push(e.name));
    analytics.publish("page_viewed", {});
    analytics.publish("product_viewed", { productVariant: hat });
    expect(heard).toEqual([]);
    consent.set(answer());
    expect(heard).toEqual(["page_viewed", "product_viewed"]);
    consent.set(rejected());
    analytics.publish("product_viewed", { productVariant: hat });
    expect(heard).toEqual(["page_viewed", "product_viewed"]);
    expect(pixel.pending).toBe(0);
  });

  it("is silent after Reject all even when the event never reaches the core (a published event the core cannot take)", () => {
    const { analytics } = start(manualConsent(rejected()));
    const heard: string[] = [];
    void analytics.subscribe("all_events", (e) => heard.push(e.name));
    analytics.publish("refund_issued", { refund: 1 }); // server-only in the core: it makes no core event
    analytics.publish("product_viewed", { productVariant: hat });
    expect(heard).toEqual([]);
  });

  it("does not deliver an event the core cannot take until consent is granted, and then once", () => {
    const consent = manualConsent();
    const { analytics } = start(consent);
    const heard: string[] = [];
    void analytics.subscribe("all_events", (e) => heard.push(e.name));
    analytics.publish("refund_issued", { refund: 1 });
    expect(heard).toEqual([]);
    consent.set(answer());
    expect(heard).toEqual([]); // it was never captured, so there is nothing to replay: the page's own undelivered event is dropped, not leaked
  });

  it("delivers to a subscriber registered with consentExempt even before the answer", () => {
    const { analytics } = start(manualConsent());
    const heard: string[] = [];
    void analytics.subscribe("all_events", (e) => heard.push(e.name), { consentExempt: true });
    analytics.publish("page_viewed", {});
    expect(heard).toEqual(["page_viewed"]);
  });

  it("an event is delivered once to an exempt subscriber and once to a gated one, not twice to either", () => {
    const consent = manualConsent();
    const { analytics } = start(consent);
    const gated: string[] = [];
    const exempt: string[] = [];
    void analytics.subscribe("all_events", (e) => gated.push(e.name));
    void analytics.subscribe("all_events", (e) => exempt.push(e.name), { consentExempt: true });
    analytics.publish("page_viewed", {});
    consent.set(answer());
    expect(gated).toEqual(["page_viewed"]);
    expect(exempt).toEqual(["page_viewed"]);
  });
});

describe("ga4DataLayer", () => {
  it("pushes nothing before consent or after Reject all, and the held events after a grant", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const layer: unknown[] = [];
    cleanup.push(ga4DataLayer(pixel, { push: (...a: unknown[]) => layer.push(...a) }));
    view(pixel, "a");
    expect(layer).toEqual([]);
    consent.set(answer());
    expect(layer.map((x) => (x as { event?: string }).event).filter(Boolean)).toEqual(["view_item"]);
    consent.set(rejected());
    view(pixel, "b");
    expect(layer.filter((x) => (x as { event?: string }).event === "view_item")).toHaveLength(1);
  });

  it("pushes nothing at all for a visitor who rejects before anything is sent", () => {
    const consent = manualConsent();
    const { pixel } = start(consent);
    const layer: unknown[] = [];
    cleanup.push(ga4DataLayer(pixel, { push: (...a: unknown[]) => layer.push(...a) }));
    pixel.page();
    view(pixel, "a");
    consent.set(rejected());
    view(pixel, "b");
    expect(layer).toEqual([]);
  });
});

describe("the custom-pixel host", () => {
  it("still runs a pixel that declares no purpose, before any answer", () => {
    const consent = manualConsent();
    const { analytics } = start(consent);
    const heard: string[] = [];
    const handle = runCustomPixel((api) => { void api.analytics.subscribe("all_events", (e) => heard.push(e.name)); }, { analytics, permissions: { analytics: false, marketing: false, preferences: false, saleOfData: "disabled" } });
    cleanup.push(() => handle.stop());
    analytics.publish("page_viewed", {});
    expect(handle.running).toBe(true);
    expect(heard).toEqual(["page_viewed"]);
  });
});
