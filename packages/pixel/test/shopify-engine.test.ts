import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, ConsentCategories, Pixel } from "../src/index.ts";
import type { ShopifyAnalytics } from "../src/shopify/analytics.ts";
import { ENGINE_EVENTS, engineEncoder, purchaseId } from "../src/shopify/engine.ts";
import type { EngineBody } from "../src/shopify/engine.ts";
import { initShopify } from "../src/shopify/init.ts";
import { STANDARD_EVENT_NAMES } from "../src/shopify/registry.ts";
import type { Transport } from "../src/transport.ts";
import { data } from "./support/shopify-data.ts";
import { completed } from "./support/shopify-fixtures.ts";
import { acceptEngineBody, BatchError, parseBatch } from "./support/engine-collector.ts";

const uuid = (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })();
let bodies: EngineBody[];
const transport: Transport = async (_url, body) => { bodies.push(JSON.parse(body)); return "ok"; };
let pixel: Pixel, analytics: ShopifyAnalytics;
const clear = () => document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; });
const start = (over: Record<string, unknown> = {}) => { ({ pixel, analytics } = initShopify({ collector: "/api/collect", token: "tok", flushMs: 0, transport, newId: uuid, consent: staticConsent(true), ...over })); };
const events = () => bodies.flatMap((b) => b.events);
const MARKETING_OFF: Partial<ConsentCategories> = { analytics: true, marketing: false, preferences: true, saleOfData: true };

beforeEach(() => { bodies = []; clear(); localStorage.clear(); history.replaceState({}, "", "/products/hat"); });
afterEach(() => { analytics?.destroy(); pixel?.destroy(); });

describe("engine encoder: one bad event never drops its batch (review M4)", () => {
  it("sends 3 good events and drops only the checkout_started that has no products", async () => {
    start({ flushMs: 60_000, batchSize: 100 }); // one request holds all four
    const track = pixel.track as unknown as (n: string, p: object) => unknown;
    pixel.page();
    track("product_viewed", { product: { product_id: "p1", name: "Hat", price_minor: 1999 }, currency: "USD" });
    track("checkout_started", { currency: "USD", value_minor: 100 }); // no `products`: the translation throws
    pixel.page();
    await pixel.flush();
    expect(pixel.pending).toBe(0);
    expect(events().map((e) => e.name)).toEqual(["page_viewed", "product_viewed", "page_viewed"]);
    expect(bodies).toHaveLength(1);
  });

  it("the encoder itself returns the good events when one event throws", () => {
    const encode = engineEncoder({ origin: "https://shop.example" });
    const good = (name: string, extra: object = {}) => ({ type: "track", event_name: name, event_id: `${name}-${Math.random()}`, occurred_at: new Date().toISOString(), sequence: 1, identity: { instance_id: "c", session_id: "s", user_id: null }, context: { page_path: "/", referrer_origin: null, user_agent: "ua", locale: "en", library: { name: "x", version: "1" } }, consent: { analytics_storage: "granted", ad_storage: "denied", functionality_storage: "denied", sale_of_data: "denied" }, properties: { product: { product_id: "p" }, currency: "USD", ...extra } });
    const bad = { ...good("checkout_started"), properties: { currency: "USD", value_minor: 1 } };
    const batch = { protocol_version: "archway.event.v1", request_id: "r", sent_at: new Date().toISOString(), consent: { analytics_storage: "granted", ad_storage: "denied", functionality_storage: "denied", sale_of_data: "denied" }, events: [good("product_viewed"), bad, good("product_viewed"), good("product_viewed")] } as unknown as ArchwayBatch;
    const body = encode(batch);
    expect(body?.events.map((e) => e.name)).toEqual(["product_viewed", "product_viewed", "product_viewed"]);
  });
});

describe("engine encoder: what the engine collector accepts", () => {
  it("encodes one event of every one of the 13 standard names, and the engine takes the whole body", async () => {
    start();
    for (const name of ENGINE_EVENTS) analytics.publish(name, data[name] as never);
    await pixel.flush();
    const accepted = bodies.flatMap((b) => acceptEngineBody(b));
    expect(accepted.map((e) => e.name).sort()).toEqual([...ENGINE_EVENTS].sort());
    expect(accepted).toHaveLength(13);
  });

  it("the body has the engine's exact top-level shape", async () => {
    start({ consent: staticConsent({ analytics: true, marketing: false, preferences: true, saleOfData: false }) });
    analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(bodies).toHaveLength(1);
    const body = bodies[0]!;
    expect(Object.keys(body).sort()).toEqual(["consent", "events", "sentAt", "token"]);
    expect(body.token).toBe("tok");
    expect(body.consent).toEqual({ analytics: true, marketing: false, preferences: true, sale_of_data: false });
    expect(Object.keys(body.events[0]!).sort()).toEqual(["clientId", "context", "data", "event_id", "name", "sessionId", "timestamp"]);
    expect(body.events[0]).toMatchObject({ name: "page_viewed", data: {}, clientId: pixel.clientId, sessionId: pixel.sessionId });
  });

  it("sets the purchase event id from the order, reducing a gid to its number (an id may not hold a slash)", async () => {
    start();
    analytics.publish("checkout_completed", { checkout: { ...completed, order: { id: "gid://shopify/Order/5551234567", customer: null } } });
    analytics.publish("checkout_completed", { checkout: { ...completed, order: { id: "5551234568", customer: null } } });
    await pixel.flush();
    expect(events().map((e) => e.event_id)).toEqual(["purchase_5551234567", "purchase_5551234568"]);
    expect(acceptEngineBody(bodies[0]).map((e) => e.eventId)).toEqual(["purchase_5551234567", "purchase_5551234568"]);
    expect(purchaseId("order #10/01")).toBe("purchase_01");
    expect(purchaseId("abc")).toBe("purchase_abc");
    expect(purchaseId("a/b c")).toMatch(/^[A-Za-z0-9_.:-]{8,128}$/);
  });

  it("uses the core's uuid as the event id of everything else", async () => {
    start();
    analytics.publish("product_viewed", { productVariant: data.product_viewed.productVariant });
    await pixel.flush();
    expect(events()[0]!.event_id).toMatch(/^00000000-0000-4000-8000-/);
  });

  it("drops events the engine cannot take: custom events, alert_displayed, ui_extension_errored and the non-Shopify verbs", async () => {
    start();
    analytics.publish("my_app:thing", { a: 1 });
    analytics.publish("alert_displayed", data.alert_displayed);
    analytics.publish("ui_extension_errored", data.ui_extension_errored);
    pixel.track("lead_submitted", { lead_type: "demo" });
    pixel.track("product_list_viewed", { list_type: "search", products: [] });
    pixel.identify("u1");
    pixel.group("g");
    await pixel.flush();
    expect(bodies).toHaveLength(0);
    analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(events().map((e) => e.name)).toEqual(["page_viewed"]);
  });

  it("returns exactly null (not undefined) when nothing is left, and for a batch without analytics consent", () => {
    const enc = engineEncoder();
    const base = { protocol_version: "archway.event.v1", request_id: "r", sent_at: new Date().toISOString() } as const;
    expect(enc({ ...base, consent: { analytics_storage: "granted" }, events: [{ type: "identify", event_name: "identify", properties: {} }] } as unknown as ArchwayBatch)).toBeNull();
    expect(enc({ ...base, consent: { analytics_storage: "denied" }, events: [{}] } as unknown as ArchwayBatch)).toBeNull();
    expect(enc({ ...base, consent: { analytics_storage: "unknown" }, events: [{}] } as unknown as ArchwayBatch)).toBeNull();
  });

  it("holds events until the visitor answers, then sends one batch that carries the answer", async () => {
    const consent = manualConsent();
    start({ consent });
    analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(bodies).toHaveLength(0);
    consent.set({ decided: true, source: "static", categories: { analytics: true, marketing: false, preferences: false, saleOfData: true } });
    await pixel.flush();
    expect(bodies[0]!.consent).toEqual({ analytics: true, marketing: false, preferences: false, sale_of_data: true });
    expect(() => acceptEngineBody(bodies[0])).not.toThrow();
  });

  it("never sends more than 100 events a request, whatever batchSize says", async () => {
    start({ batchSize: 500 });
    for (let i = 0; i < 150; i++) analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(events()).toHaveLength(150);
    expect(Math.max(...bodies.map((b) => b.events.length))).toBeLessThanOrEqual(100);
    for (const b of bodies) expect(() => acceptEngineBody(b)).not.toThrow();
  });
});

describe("engine encoder: context.archway and what the engine's redaction leaves", () => {
  it("carries the core data the engine has no column for, built from the core event", async () => {
    history.replaceState({}, "", "/products/hat?utm_source=news&utm_medium=email&utm_campaign=spring&gclid=G123&fbclid=F456");
    start();
    pixel.identify("user-9");
    analytics.publish("product_viewed", { productVariant: data.product_viewed.productVariant });
    await pixel.flush();
    history.replaceState({}, "", "/other?q=1"); // the encoder ran at flush; the event's own page is what it holds
    const e = events()[0]!;
    expect(e.context.document.location.pathname).toBe("/products/hat");
    expect(e.context.document.location.search).toBe("");
    expect(e.context.archway).toMatchObject({
      v: 1, protocol: "archway.event.v1", core_event_id: e.event_id, sequence: 2, user_id: "user-9", client_id_source: "created",
      consent: { analytics_storage: "granted", ad_storage: "granted", consent_scope: "marketing", source: "static" },
      click_ids: { gclid: "G123", fbclid: "F456" }, campaign: { source: "news", medium: "email", campaign: "spring" },
    });
    const stored = acceptEngineBody(bodies[0])[0]!;
    expect((stored.context.archway as { campaign: Record<string, string> }).campaign.campaign).toBe("spring"); // survives the engine's redaction (a key named `name` would not)
    expect((stored.context.archway as { click_ids: Record<string, string> }).click_ids.gclid).toBe("G123");
  });

  it("sends no click ids when marketing was not granted at capture", async () => {
    history.replaceState({}, "", "/?gclid=G123");
    start({ consent: staticConsent(MARKETING_OFF) });
    analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(events()[0]!.context.archway).not.toHaveProperty("click_ids");
    expect(bodies[0]!.consent.marketing).toBe(false);
  });

  it("sends the ad fields and the touch in context.archway, and they survive the engine's redaction", async () => {
    history.replaceState({}, "", "/landing?utm_source=news&utm_campaign=spring&utm_id=u1&ad_id=ad1&adset_id=set1&campaign_id=c1&placement=feed");
    start();
    analytics.publish("page_viewed", {});
    await pixel.flush();
    const archway = events()[0]!.context.archway as Record<string, Record<string, string>>;
    expect(archway.campaign).toEqual({ source: "news", campaign: "spring" });
    expect(archway.ad).toEqual({ utm_id: "u1", ad_id: "ad1", adset_id: "set1", campaign_id: "c1", placement: "feed" });
    expect(archway.touch).toMatchObject({ landing_path: "/landing", referrer_origin: null });
    expect(acceptEngineBody(bodies[0])[0]!.context.archway).toMatchObject({ ad: { ad_id: "ad1" }, touch: { id: archway.touch!.id } });
  });

  it("sheds click ids, campaign, touch and ad fields, in that order, and consent last, when the context is over 8 KB", async () => {
    const shed = ["click_ids", "campaign", "touch", "ad", "consent"];
    const seen = new Set<string>();
    for (let n = 800; n <= 2000; n += 10) { // a longer path squeezes the context harder
      bodies = []; clear(); localStorage.clear();
      history.replaceState({}, "", `/${"p".repeat(n)}?utm_source=news&utm_term=${"t".repeat(256)}&utm_content=${"c".repeat(256)}&ad_id=ad1&gclid=${"g".repeat(512)}`);
      start();
      analytics.publish("page_viewed", {});
      await pixel.flush();
      analytics?.destroy(); pixel?.destroy();
      const e = events()[0];
      if (!e) continue; // nothing left to shed: the event is dropped
      expect(Buffer.byteLength(JSON.stringify(e.context))).toBeLessThanOrEqual(8 * 1024);
      const kept = shed.filter((k) => k in (e.context.archway as object));
      expect(kept).toEqual(shed.slice(shed.length - kept.length)); // what stays is the tail of the order
      if (kept.length) seen.add(kept[0]!);
      for (const k of ["touch", "ad"]) if (k in (e.context.archway as object)) expect(e.context.archway).toHaveProperty("consent"); // never without the event's own consent block
    }
    expect([...seen]).toEqual(expect.arrayContaining(["click_ids", "campaign", "touch", "ad", "consent"])); // the sweep reached every step
  });

  it("records what the engine's redaction removes (docs/collector-gaps.md)", async () => {
    start();
    analytics.publish("checkout_completed", { checkout: completed });
    await pixel.flush();
    const stored = acceptEngineBody(bodies[0])[0]!;
    const co = (stored.data as { checkout: Record<string, unknown> }).checkout;
    expect(co).not.toHaveProperty("token"); // the checkout token
    expect((co.order as Record<string, unknown>)).toEqual({ id: "5551234567" }); // `customer` is dropped, so isFirstOrder is carried in context.archway instead
    expect((stored.context.archway as Record<string, unknown>).is_first_order).toBe(true);
    expect(JSON.stringify(stored.data)).not.toMatch(/ada@example|Lovelace|1 Main St/);
  });

  it("keeps the context under the engine's 8 KB, shedding click ids first", async () => {
    const long = (c: string) => c.repeat(512);
    history.replaceState({}, "", `/?gclid=${long("a")}&gbraid=${long("b")}&wbraid=${long("c")}&fbclid=${long("d")}&ttclid=${long("e")}&epik=${long("f")}&ScCid=${long("g")}&msclkid=${long("h")}&twclid=${long("i")}&rdt_cid=${long("j")}&aleid=${long("k")}&alart=${long("l")}&utm_source=${"s".repeat(256)}&utm_campaign=${"n".repeat(256)}`);
    start();
    analytics.publish("page_viewed", {});
    await pixel.flush();
    const ctx = JSON.stringify(events()[0]!.context);
    expect(Buffer.byteLength(ctx)).toBeLessThanOrEqual(8 * 1024);
    expect(events()[0]!.context.archway).not.toHaveProperty("click_ids");
    expect(events()[0]!.context.archway).toMatchObject({ v: 1 });
    expect(() => acceptEngineBody(bodies[0])).not.toThrow();
  });

  it("reports where the client id came from", async () => {
    document.cookie = "_archway_cid=server-made-id; Path=/";
    start();
    analytics.publish("page_viewed", {});
    await pixel.flush();
    expect(events()[0]!.context.archway).toMatchObject({ client_id_source: "cookie" });
    expect(events()[0]!.clientId).toBe("server-made-id");
  });
});

describe("the archway encoder and the validator itself", () => {
  it("encode: 'archway' sends the core batch as is", async () => {
    start({ encode: "archway" });
    analytics.publish("product_viewed", { productVariant: data.product_viewed.productVariant });
    await pixel.flush();
    const batch = bodies[0] as unknown as ArchwayBatch;
    expect(batch.protocol_version).toBe("archway.event.v1");
    expect(batch.events[0]!.event_name).toBe("product_viewed");
  });

  it("the copied validator refuses what the engine refuses", () => {
    const ok = { event_id: "abcdefgh", name: "page_viewed", timestamp: new Date().toISOString(), data: {}, context: {} };
    const body = (e: object, consent: object = { analytics: true }) => ({ consent, events: [{ ...ok, ...e }] });
    expect(() => acceptEngineBody(body({}))).not.toThrow();
    expect(() => acceptEngineBody(body({}, { analytics: false }))).toThrow(BatchError);
    expect(() => acceptEngineBody(body({ event_id: "purchase_gid://x/1" }))).toThrow(/event_id/);
    expect(() => acceptEngineBody(body({ event_id: "short" }))).toThrow(/event_id/);
    expect(() => acceptEngineBody(body({ name: "alert_displayed" }))).toThrow(/standard/);
    expect(() => acceptEngineBody(body({ context: { x: "y".repeat(9000) } }))).toThrow(/8 KB/);
    expect(() => acceptEngineBody(body({ data: { x: "y".repeat(33_000) } }))).toThrow(/32 KB/);
    expect(() => acceptEngineBody(body({ timestamp: new Date(Date.now() + 3_600_000).toISOString() }))).toThrow(/future/);
    expect(() => parseBatch({ consent: { analytics: true }, events: Array.from({ length: 101 }, () => ok) }, new Date())).toThrow(/100/);
    expect(() => acceptEngineBody({ consent: { analytics: true }, events: [] })).toThrow(/non-empty/);
  });

  it("covers every standard event in the registry or states why it is left out", () => {
    expect(STANDARD_EVENT_NAMES.filter((n) => !ENGINE_EVENTS.includes(n)).sort()).toEqual(["alert_displayed", "ui_extension_errored"]);
  });
});
