// Cross-spec DRY conformance suite: holds @archwayai/pixel's zero-dependency browser contract against published @archwayai/connections-spec.
// @archwayai/connections-spec stays strictly in root devDependencies so @archwayai/pixel and @archwayai/cmp remain zero-runtime-dependency packages.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  applyConsentGate,
  BatchBody,
  CLICK_ID_KEYS,
  consentFromCategories,
  effectiveScope,
  familyOf,
  isKnownEvent,
  isUndecidedConsent,
  parseEvent,
  PROTOCOL_VERSION as CONNECTIONS_PROTOCOL_VERSION,
  sanitizeIdentityId,
  sourceTrust,
} from "@archwayai/connections-spec";
import connectionsSchema from "@archwayai/connections-spec/schema.json" with { type: "json" };
import {
  ALL_CONSENT,
  CLICK_ID_PARAMS,
  consentBlock,
  createPixel,
  EVENT_NAMES,
  manualConsent,
  NO_CONSENT,
  PROTOCOL_VERSION as PIXEL_PROTOCOL_VERSION,
  sanitizeId,
  staticConsent,
  VERSION,
} from "../src/index.ts";
import type { ArchwayBatch, ConsentSnapshot, EventProperties, FamilyEventName, Pixel } from "../src/index.ts";
import { initShopify } from "../src/shopify/init.ts";
import { ENGINE_EVENTS } from "../src/shopify/engine.ts";
import type { EngineBody } from "../src/shopify/engine.ts";
import type { ShopifyAnalytics } from "../src/shopify/analytics.ts";
import { Batch, Context, Event, SCHEMA_ID } from "../src/spec/schema.ts";
import type { Transport } from "../src/transport.ts";
import { data as shopifyData } from "./support/shopify-data.ts";
import { completed } from "./support/shopify-fixtures.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../../..");

const uuid = (() => {
  let n = 0;
  return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
})();

let sent: ArchwayBatch[];
const transport: Transport = async (_url, body) => {
  sent.push(JSON.parse(body));
  return "ok";
};
let pixels: Pixel[] = [];
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const p = createPixel({ collector: "/v1/batch", consent: staticConsent(true), transport, newId: uuid, flushMs: 60_000, batchSize: 100, ...over });
  pixels.push(p);
  return p;
};

const clearCookies = () => {
  document.cookie.split(";").forEach((c) => {
    const name = c.split("=")[0]?.trim();
    if (name) document.cookie = `${name}=; Max-Age=0; Path=/`;
  });
};

beforeEach(() => {
  sent = [];
  localStorage.clear();
  clearCookies();
  history.replaceState({}, "", "/products/hat");
});

afterEach(() => {
  for (const p of pixels) p.destroy();
  pixels = [];
});

const SAMPLE_PRODUCT = { product_id: "gid://shopify/Product/42", variant_id: "v1", sku: "HAT-BLK", name: "Wool Hat", brand: "Archway", category: "Accessories", price_minor: 2499, quantity: 2 };
const SAMPLE_CHECKOUT = { checkout_id: "chk_1", currency: "USD", value_minor: 5498, subtotal_minor: 4998, shipping_minor: 500, tax_minor: 0, discount_minor: 0, coupon: "WELCOME", products: [SAMPLE_PRODUCT] };

const FAMILY_FIXTURES: { [K in FamilyEventName]: EventProperties[K] } = {
  product_viewed: { product: SAMPLE_PRODUCT, currency: "USD" },
  product_list_viewed: { list_id: "col_1", list_name: "Hats", list_type: "collection", currency: "USD", products: [SAMPLE_PRODUCT] },
  product_list_item_selected: { list_id: "col_1", list_name: "Hats", product: SAMPLE_PRODUCT, currency: "USD" },
  promotion_viewed: { promotion_id: "promo_1", promotion_name: "Winter Sale", creative: "hero", slot: "top" },
  promotion_selected: { promotion_id: "promo_1", promotion_name: "Winter Sale", creative: "hero", slot: "top" },
  search_submitted: { query: "wool hat", currency: "USD", products: [SAMPLE_PRODUCT] },
  product_added: { operation_id: "op_1", cart_id: "cart_1", product: SAMPLE_PRODUCT, currency: "USD" },
  product_removed: { operation_id: "op_2", cart_id: "cart_1", product: SAMPLE_PRODUCT, currency: "USD" },
  product_added_to_wishlist: { wishlist_id: "wl_1", product: SAMPLE_PRODUCT, currency: "USD" },
  cart_viewed: { cart_id: "cart_1", currency: "USD", value_minor: 4998, products: [SAMPLE_PRODUCT] },
  coupon_applied: { coupon: "WELCOME", cart_id: "cart_1", currency: "USD", discount_minor: 500 },
  coupon_removed: { coupon: "WELCOME", cart_id: "cart_1" },
  checkout_started: SAMPLE_CHECKOUT,
  checkout_contact_info_submitted: SAMPLE_CHECKOUT,
  checkout_address_info_submitted: SAMPLE_CHECKOUT,
  checkout_shipping_info_submitted: SAMPLE_CHECKOUT,
  payment_info_submitted: SAMPLE_CHECKOUT,
  purchase_observed: { ...SAMPLE_CHECKOUT, conversion_key: "order:1001", order_id: "1001", is_first_order: true },
  refund_issued: { conversion_key: "order:1001", order_id: "1001", refund_id: "ref_1", currency: "USD", value_minor: 2499, products: [SAMPLE_PRODUCT] },
  user_signed_up: { method: "email" },
  user_logged_in: { method: "passkey" },
  lead_submitted: { lead_type: "newsletter", form_id: "f_lead", currency: "USD", value_minor: 0 },
  form_submitted: { form_id: "f_contact", form_name: "Contact" },
  video_started: { video_id: "vid_1", title: "Story", provider: "vimeo", duration_s: 90 },
  video_progress: { video_id: "vid_1", percent: 50, title: "Story", provider: "vimeo" },
  video_completed: { video_id: "vid_1", title: "Story", provider: "vimeo", duration_s: 90 },
  file_downloaded: { file_name: "lookbook.pdf", file_extension: "pdf", url: "https://shop.example/lookbook.pdf" },
  message_impression: { channel: "in_app", message_id: "msg_1", campaign_id: "cmp_1", journey_id: "jrn_1", step_id: "st_1" },
  message_clicked: { channel: "in_app", message_id: "msg_1", campaign_id: "cmp_1", url: "https://shop.example/hats", link_id: "lnk_1" },
  message_dismissed: { channel: "in_app", message_id: "msg_1", reason: "closed" },
  experiment_exposed: { experiment_id: "exp_1", variant_id: "var_b", flag_key: "hero_v2", is_holdout: false, assignment_source: "server" },
};

describe("package boundary: zero-bloat runtime dependencies preserved", () => {
  it("keeps @archwayai/pixel zero-dependency and excludes @archwayai/connections-spec and zod from both published packages", () => {
    const pixelPkg = JSON.parse(readFileSync(resolve(REPO_ROOT, "packages/pixel/package.json"), "utf8")) as { version?: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string> };
    expect(pixelPkg.dependencies ?? {}, "packages/pixel must stay zero-dependency").toEqual({});
    expect(VERSION, "packages/pixel/src/version.ts must match package.json version").toBe(pixelPkg.version);

    for (const pkgPath of ["packages/pixel/package.json", "packages/cmp/package.json"]) {
      const pkg = JSON.parse(readFileSync(resolve(REPO_ROOT, pkgPath), "utf8")) as { dependencies?: Record<string, string>; peerDependencies?: Record<string, string> };
      const allDeps = { ...pkg.dependencies, ...pkg.peerDependencies };
      expect(allDeps, `${pkgPath} must not depend on @archwayai/connections-spec`).not.toHaveProperty("@archwayai/connections-spec");
      expect(allDeps, `${pkgPath} must not depend on zod`).not.toHaveProperty("zod");
    }
  });

  it("aligns protocol version and schema $id with @archwayai/connections-spec", () => {
    expect(PIXEL_PROTOCOL_VERSION).toBe(CONNECTIONS_PROTOCOL_VERSION);
    expect(PIXEL_PROTOCOL_VERSION).toBe("archway.event.v1");
    expect((connectionsSchema as { $id?: string }).$id).toBe(SCHEMA_ID);
  });
});

describe("vocabulary conformance: every Pixel event parses as a canonical Connections event", () => {
  it("parses all 30 browser-trackable documented events and 1 server-only refund event into known canonical events", async () => {
    const p = make();
    for (const name of EVENT_NAMES) {
      if (name === "refund_issued") continue;
      p.track(name, FAMILY_FIXTURES[name] as never);
    }
    await p.flush();

    expect(sent).toHaveLength(1);
    const batch = sent[0]!;
    expect(Batch.safeParse(batch).success).toBe(true);

    const parsedBatch = BatchBody.safeParse(batch);
    expect(parsedBatch.success).toBe(true);
    if (!parsedBatch.success) return;

    expect(parsedBatch.data.events).toHaveLength(EVENT_NAMES.length - 1);
    expect(parsedBatch.data.sentAt).toBe(batch.sent_at);

    const batchConsent = consentFromCategories(parsedBatch.data.consent);
    for (const rawEvent of parsedBatch.data.events) {
      const res = parseEvent(rawEvent, { consent: batchConsent, sentAt: parsedBatch.data.sentAt, origin: "https://shop.example" });
      expect(res.ok, `failed to parse ${(rawEvent as { event_name?: string }).event_name}: ${res.ok ? "" : JSON.stringify(res.issues)}`).toBe(true);
      if (!res.ok) continue;
      expect(isKnownEvent(res.event.event_name), `expected known canonical event for ${(rawEvent as { event_name?: string }).event_name}, got ${res.event.event_name}`).toBe(true);
      expect(res.event.protocol_version).toBe("archway.event.v1");
      expect(res.event.sent_at).toBe(batch.sent_at);
      expect(res.event.context.page_url).toBe("https://shop.example/products/hat");
      expect(sourceTrust(res.event.source)).toBe(1);
    }

    // Server-only `refund_issued` envelope also conforms to both Pixel's zod schema and Connections' canonical `refund` event.
    const baseEvent = batch.events[0]!;
    const refundEnvelope = {
      ...baseEvent,
      event_id: uuid(),
      source: "server" as const,
      type: "track" as const,
      event_name: "refund_issued" as const,
      properties: FAMILY_FIXTURES.refund_issued,
    };
    expect(Event.safeParse(refundEnvelope).success).toBe(true);
    const refundRes = parseEvent(refundEnvelope);
    expect(refundRes.ok).toBe(true);
    if (refundRes.ok) {
      expect(refundRes.event.event_name).toBe("refund");
      expect(isKnownEvent(refundRes.event.event_name)).toBe(true);
      expect(sourceTrust(refundRes.event.source)).toBe(2);
      expect(refundRes.event.properties.value_minor).toBe(2499);
    }
  });

  it("parses all non-track verbs (page, screen, identify, alias, group, consent_changed) and custom events", async () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp", region: "US-CA", policyRevision: "2026-12" });
    const p = make({ consent });
    p.page({ name: "Home", category: "Storefront" });
    p.screen({ name: "Cart", category: "Mobile" });
    p.identify("usr_42", { email: "ada@example.com", firstName: "Ada", tier: "vip" });
    p.alias("usr_42", "anon_prev");
    p.group("org_9", { plan: "growth" });
    p.custom("my_app:quiz_done", { score: 9 });
    // Trigger automatic `consent_changed` event (analytics still allowed, marketing off).
    consent.set({ decided: true, categories: { analytics: true, marketing: false, preferences: true, saleOfData: true }, source: "cmp", region: "US-CA", policyRevision: "2026-12" });
    await p.flush();

    const rawEvents = sent.flatMap((b) => b.events);
    const parsed = rawEvents.map((ev) => {
      const res = parseEvent(ev, { origin: "https://shop.example" });
      expect(res.ok, `verb ${ev.type}/${ev.event_name} failed: ${res.ok ? "" : JSON.stringify(res.issues)}`).toBe(true);
      return res.ok ? res.event : null;
    });

    const names = parsed.map((e) => e?.event_name);
    expect(names).toEqual(["page_view", "screen_view", "identify", "alias", "group", "my_app_quiz_done", "consent_updated"]);

    const identifyEvent = parsed[2]!;
    expect(identifyEvent.traits).toMatchObject({ email: "ada@example.com", first_name: "Ada", extra: { tier: "vip" } });
    expect(identifyEvent.properties).not.toHaveProperty("traits");
    // Consent gate strips hoisted traits below `analytics`.
    const deniedIdentify = applyConsentGate(identifyEvent, "denied");
    expect(deniedIdentify.traits).toEqual({});
    expect(deniedIdentify.identity.user_id).toBeNull();

    const customEvent = parsed[5]!;
    expect(familyOf(customEvent.event_name)).toBe("custom");
  });
});

describe("click-id union and consent-gate parity", () => {
  it("keeps Pixel's 19-key ClickIds schema identical to Connections' CLICK_ID_KEYS", () => {
    const pixelSchemaKeys = Object.keys(Context.shape.click_ids.unwrap().shape).sort();
    const connectionsKeys = [...CLICK_ID_KEYS].sort();
    expect(pixelSchemaKeys).toEqual(connectionsKeys);

    const paramAndCookieKeys = [...new Set([...Object.values(CLICK_ID_PARAMS), "fbc", "fbp", "ga", "gcl_aw", "ttp"])].sort();
    expect(paramAndCookieKeys).toEqual(connectionsKeys);
  });

  it("preserves captured click IDs under marketing consent and strips marketing IDs (keeping ga) under analytics scope", async () => {
    history.replaceState({}, "", "/products/hat?gclid=g123&fbclid=fb456&ScCid=sc789&_kx=kx01&aleid=al02");
    const p = make();
    p.page();
    await p.flush();

    const raw = sent[0]!.events[0]!;
    const withGa = {
      ...raw,
      context: { ...raw.context, click_ids: { ...raw.context.click_ids, ga: "GA1.1.123456.789" } },
    };
    const res = parseEvent(withGa, { origin: "https://shop.example" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const atMarketing = applyConsentGate(res.event, "marketing");
    expect(atMarketing.context.click_ids).toMatchObject({ gclid: "g123", fbclid: "fb456", sccid: "sc789", kx: "kx01", aleid: "al02", ga: "GA1.1.123456.789" });

    const atAnalytics = applyConsentGate(res.event, "analytics");
    expect(atAnalytics.context.click_ids).toEqual({ ga: "GA1.1.123456.789" });

    const atDenied = applyConsentGate(res.event, "denied");
    expect(atDenied.context.click_ids).toEqual({});
  });
});

describe("consent block and effectiveScope parity", () => {
  const cases: [string, ConsentSnapshot][] = [
    ["all granted (marketing)", { decided: true, categories: ALL_CONSENT, source: "cmp", region: "DE", policyRevision: "2026-12" }],
    ["analytics only (marketing denied)", { decided: true, categories: { analytics: true, marketing: false, preferences: true, saleOfData: true }, source: "cmp", region: "DE", policyRevision: "2026-12" }],
    ["saleOfData opt-out caps marketing to analytics", { decided: true, categories: { analytics: true, marketing: true, preferences: true, saleOfData: false }, source: "cmp", region: "US-CA", policyRevision: "2026-12" }],
    ["GPC caps marketing to analytics", { decided: true, categories: ALL_CONSENT, source: "cmp", region: "US-CA", gpc: true, policyRevision: "2026-12" }],
    ["analytics denied -> denied", { decided: true, categories: NO_CONSENT, source: "cmp", region: "DE", policyRevision: "2026-12" }],
    ["analytics denied even if marketing true -> denied", { decided: true, categories: { analytics: false, marketing: true, preferences: false, saleOfData: true }, source: "shopify" }],
    ["undecided banner -> unknown", { decided: false, categories: NO_CONSENT, source: "unknown" }],
  ];

  it.each(cases)("%s yields identical effectiveScope in Connections", (_label, snap) => {
    const block = consentBlock(snap);
    const normalized = consentFromCategories(block);
    expect(normalized).toBeDefined();
    expect(effectiveScope(normalized)).toBe(block.consent_scope);
    if (snap.region) expect(normalized?.region).toBe(snap.region);
    if (snap.gpc) expect(normalized?.gpc).toBe(true);
  });
});

describe("commerce money, item normalization, and poison-ID parity", () => {
  it("normalizes Pixel product/products and integer minor units across 0, 2, and 3 decimal currencies", async () => {
    const p = make();
    p.track("product_viewed", { product: { product_id: "p_jpy", price_minor: 1500, quantity: 1 }, currency: "JPY" });
    p.track("purchase_observed", {
      conversion_key: "order:kwd-1",
      order_id: "kwd-1",
      currency: "KWD",
      value_minor: 12500,
      shipping_minor: 1000,
      tax_minor: 500,
      products: [{ product_id: "p_kwd", price_minor: 11000, quantity: 1 }],
    });
    await p.flush();

    const [jpyRaw, kwdRaw] = sent[0]!.events;
    const jpy = parseEvent(jpyRaw);
    const kwd = parseEvent(kwdRaw);
    expect(jpy.ok && kwd.ok).toBe(true);
    if (!jpy.ok || !kwd.ok) return;

    expect(jpy.event.event_name).toBe("product_view");
    expect(jpy.event.properties.items).toEqual([{ item_id: "p_jpy", price_minor: 1500, quantity: 1 }]);

    expect(kwd.event.event_name).toBe("purchase_observed");
    expect(kwd.event.properties.currency).toBe("KWD");
    expect(kwd.event.properties.value_minor).toBe(12500);
    expect(kwd.event.properties.shipping_minor).toBe(1000);
    expect(kwd.event.properties.tax_minor).toBe(500);
    expect(kwd.event.properties.items).toEqual([{ item_id: "p_kwd", price_minor: 11000, quantity: 1 }]);
  });

  it("coerces poison identity sentinels identically in sanitizeId and sanitizeIdentityId", () => {
    const poisons = [
      "", "   ", "null", "NULL", "undefined", "none", "nil", "nan", "anonymous", "anon",
      "guest", "unknown", "n/a", "na", "-1", "false", "true", "0", "0000", "00000000-0000-0000-0000-000000000000",
    ];
    for (const bad of poisons) {
      expect(sanitizeId(bad), `pixel sanitizeId(${JSON.stringify(bad)})`).toBeNull();
      expect(sanitizeIdentityId(bad), `connections sanitizeIdentityId(${JSON.stringify(bad)})`).toBeNull();
    }
    expect(sanitizeId("usr_abc-123")).toBe("usr_abc-123");
    expect(sanitizeIdentityId("usr_abc-123")).toBe("usr_abc-123");
  });
});

describe("Shopify engine-encoder conformance", () => {
  it("produces batches across all 13 standard Shopify events that Connections parses with purchase_<orderId> dedup and context.archway attribution intact", async () => {
    history.replaceState({}, "", "/products/hat?gclid=g_eng&fbclid=fb_eng&utm_source=meta&utm_medium=cpc&utm_campaign=launch");
    const bodies: EngineBody[] = [];
    const engineTransport: Transport = async (_url, body) => {
      bodies.push(JSON.parse(body));
      return "ok";
    };
    const { pixel, analytics }: { pixel: Pixel; analytics: ShopifyAnalytics } = initShopify({
      collector: "/api/collect",
      token: "tok",
      flushMs: 0,
      transport: engineTransport,
      newId: uuid,
      consent: staticConsent(true),
    });
    pixels.push(pixel);
    pixel.identify("usr_eng_42");
    try {
      for (const name of ENGINE_EVENTS) {
        if (name === "checkout_completed") {
          analytics.publish(name, { checkout: { ...completed, order: { id: "gid://shopify/Order/5551234567", customer: null } } });
        } else {
          analytics.publish(name, shopifyData[name] as never);
        }
      }
      await pixel.flush();
    } finally {
      analytics.destroy();
    }

    expect(bodies.length).toBeGreaterThan(0);
    const parsedNames: string[] = [];
    let purchaseEventId: string | undefined;

    for (const body of bodies) {
      const b = BatchBody.safeParse(body);
      expect(b.success).toBe(true);
      if (!b.success) continue;
      const batchConsent = consentFromCategories(b.data.consent);
      for (const ev of b.data.events) {
        const res = parseEvent(ev, { batchConsent, sentAt: b.data.sentAt, origin: "https://shop.example" });
        expect(res.ok, `Shopify engine event ${(ev as { name?: string }).name} failed: ${res.ok ? "" : JSON.stringify(res.issues)}`).toBe(true);
        if (!res.ok) continue;
        parsedNames.push(res.event.event_name);
        expect(res.event.context.click_ids).toMatchObject({ gclid: "g_eng", fbclid: "fb_eng" });
        expect(res.event.context.campaign).toMatchObject({ source: "meta", medium: "cpc", name: "launch" });
        expect(res.event.identity.user_id).toBe("usr_eng_42");
        if (res.event.event_name === "purchase_observed") {
          purchaseEventId = res.event.event_id;
          expect(sourceTrust(res.event.source)).toBe(1);
        }
      }
    }

    expect(parsedNames).toHaveLength(13);
    expect(purchaseEventId).toBe("purchase_5551234567");
  });

  it("preserves all 13 standard Shopify events, click IDs, campaign, consent, and purchase_<orderId> dedup via encode: 'archway'", async () => {
    history.replaceState({}, "", "/products/hat?gclid=g_arch&fbclid=fb_arch&utm_source=email&utm_campaign=winter");
    const archwayBatches: ArchwayBatch[] = [];
    const archwayTransport: Transport = async (_url, body) => {
      archwayBatches.push(JSON.parse(body));
      return "ok";
    };
    const { pixel, analytics }: { pixel: Pixel; analytics: ShopifyAnalytics } = initShopify({
      collector: "/v1/batch",
      encode: "archway",
      flushMs: 0,
      transport: archwayTransport,
      newId: uuid,
      consent: staticConsent(true),
    });
    pixels.push(pixel);
    try {
      for (const name of ENGINE_EVENTS) {
        if (name === "checkout_completed") {
          analytics.publish(name, { checkout: { ...completed, order: { id: "gid://shopify/Order/5551234567", customer: null } } });
        } else {
          analytics.publish(name, shopifyData[name] as never);
        }
      }
      await pixel.flush();
    } finally {
      analytics.destroy();
    }

    expect(archwayBatches.length).toBeGreaterThan(0);
    const parsedEvents = archwayBatches.flatMap((batch) => {
      const b = BatchBody.safeParse(batch);
      expect(b.success).toBe(true);
      if (!b.success) return [];
      const batchConsent = consentFromCategories(b.data.consent);
      return b.data.events.map((ev) => {
        const res = parseEvent(ev, { batchConsent, sentAt: b.data.sentAt, origin: "https://shop.example" });
        expect(res.ok, `Shopify archway-encoded event failed: ${res.ok ? "" : JSON.stringify(res.issues)}`).toBe(true);
        return res.ok ? res.event : null;
      }).filter((e): e is NonNullable<typeof e> => e !== null);
    });

    expect(parsedEvents).toHaveLength(13);
    let archwayPurchaseEventId: string | undefined;
    let archwayOrderId: unknown;
    for (const ev of parsedEvents) {
      expect(isKnownEvent(ev.event_name)).toBe(true);
      expect(ev.context.click_ids).toMatchObject({ gclid: "g_arch", fbclid: "fb_arch" });
      expect(ev.context.campaign).toMatchObject({ source: "email", name: "winter" });
      expect(effectiveScope(ev.consent)).toBe("marketing");
      if (ev.event_name === "purchase_observed") {
        archwayPurchaseEventId = ev.event_id;
        archwayOrderId = ev.properties.order_id;
      }
    }
    expect(archwayOrderId).toBe("5551234567");
    expect(archwayPurchaseEventId).toBe("purchase_5551234567");
  });
});

describe("@archwayai/connections-spec 0.2.1 interop contracts", () => {
  it("gates purchase_<orderId> dedup on identity-linking consent and never leaks order_id when denied", async () => {
    const p = make();
    p.track("purchase_observed", {
      ...SAMPLE_CHECKOUT,
      conversion_key: "order:gid://shopify/Order/999888777",
      order_id: "gid://shopify/Order/999888777",
    });
    await p.flush();

    const basePurchase = sent[0]!.events[0]!;
    const rawUuid = basePurchase.event_id;

    // Denied event MUST keep its browser UUID event_id and strip order identifiers under applyConsentGate.
    const deniedEvent = {
      ...basePurchase,
      consent: consentBlock({ decided: true, categories: NO_CONSENT, source: "cmp" }),
    };
    const parsedDenied = parseEvent(deniedEvent, { origin: "https://shop.example" });
    expect(parsedDenied.ok).toBe(true);
    if (parsedDenied.ok) {
      expect(parsedDenied.event.event_id).toBe(rawUuid);
      const gatedDenied = applyConsentGate(parsedDenied.event);
      expect(gatedDenied.properties).not.toHaveProperty("order_id");
      expect(gatedDenied.properties).not.toHaveProperty("conversion_key");
    }

    // Analytics-only consent allows identity linking so purchase_<bareOrderId> dedup still applies.
    const analyticsEvent = {
      ...basePurchase,
      consent: consentBlock({ decided: true, categories: { analytics: true, marketing: false, preferences: true, saleOfData: true }, source: "cmp" }),
    };
    const parsedAnalytics = parseEvent(analyticsEvent, { origin: "https://shop.example" });
    expect(parsedAnalytics.ok).toBe(true);
    if (parsedAnalytics.ok) {
      expect(parsedAnalytics.event.event_id).toBe("purchase_999888777");
      expect(parsedAnalytics.event.properties.order_id).toBe("999888777");
    }
  });

  it("promotes held pre-consent Pixel events under a decided batch header while preserving GPC caps and explicit per-event decisions", async () => {
    const consent = manualConsent({ decided: false, categories: NO_CONSENT, source: "unknown" });
    const p = make({ consent });
    p.page({ name: "Landing" });
    p.track("product_viewed", FAMILY_FIXTURES.product_viewed);
    expect(sent).toHaveLength(0);

    // Grant full consent: Pixel flushes held events with capture-time `unknown` under a decided `marketing` batch header.
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp", region: "US-TX", policyRevision: "2026-12" });
    await p.flush();

    expect(sent.length).toBeGreaterThan(0);
    const batch = sent[0]!;
    const parsedBatch = BatchBody.safeParse(batch);
    expect(parsedBatch.success).toBe(true);
    if (!parsedBatch.success) return;

    const batchConsent = consentFromCategories(parsedBatch.data.consent);
    expect(effectiveScope(batchConsent)).toBe("marketing");

    const heldEvents = parsedBatch.data.events.filter((ev) => (ev as { type?: string }).type !== "consent");
    expect(heldEvents).toHaveLength(2);
    for (const ev of heldEvents) {
      const evConsent = consentFromCategories((ev as { consent?: unknown }).consent);
      expect(isUndecidedConsent(evConsent)).toBe(true);

      // Explicit release-time `batchConsent` promotes the undecided placeholder to marketing.
      const promoted = parseEvent(ev, { batchConsent, sentAt: parsedBatch.data.sentAt, origin: "https://shop.example" });
      expect(promoted.ok).toBe(true);
      if (promoted.ok) {
        expect(effectiveScope(promoted.event.consent)).toBe("marketing");
      }

      // Fallback source default (`defaults.consent`) MUST NOT override explicit per-event `unknown`.
      const sourceDefaultOnly = parseEvent(ev, { consent: { scope: "marketing" }, sentAt: parsedBatch.data.sentAt, origin: "https://shop.example" });
      expect(sourceDefaultOnly.ok).toBe(true);
      if (sourceDefaultOnly.ok) {
        expect(effectiveScope(sourceDefaultOnly.event.consent)).toBe("unknown");
      }
    }

    // Capture-time `gpc: true` on an undecided held event MUST be preserved onto the promoted consent block (capped at analytics).
    const gpcHeld = {
      ...(heldEvents[0] as Record<string, unknown>),
      consent: consentBlock({ decided: false, categories: NO_CONSENT, source: "unknown", gpc: true }),
    };
    expect(isUndecidedConsent(consentFromCategories(gpcHeld.consent))).toBe(true);
    const promotedGpc = parseEvent(gpcHeld, { batchConsent: { scope: "marketing" }, origin: "https://shop.example" });
    expect(promotedGpc.ok).toBe(true);
    if (promotedGpc.ok) {
      expect(promotedGpc.event.consent.gpc).toBe(true);
      expect(effectiveScope(promotedGpc.event.consent)).toBe("analytics");
    }

    // Explicit per-event `denied` or `analytics` decisions MUST NOT be promoted by a marketing batch header.
    const explicitDenied = {
      ...(heldEvents[0] as Record<string, unknown>),
      consent: consentBlock({ decided: true, categories: NO_CONSENT, source: "cmp" }),
    };
    const explicitAnalytics = {
      ...(heldEvents[0] as Record<string, unknown>),
      consent: consentBlock({ decided: true, categories: { analytics: true, marketing: false, preferences: true, saleOfData: true }, source: "cmp" }),
    };
    expect(isUndecidedConsent(consentFromCategories(explicitDenied.consent))).toBe(false);
    expect(isUndecidedConsent(consentFromCategories(explicitAnalytics.consent))).toBe(false);

    const parsedExplicitDenied = parseEvent(explicitDenied, { batchConsent: { scope: "marketing" }, origin: "https://shop.example" });
    const parsedExplicitAnalytics = parseEvent(explicitAnalytics, { batchConsent: { scope: "marketing" }, origin: "https://shop.example" });
    expect(parsedExplicitDenied.ok && parsedExplicitAnalytics.ok).toBe(true);
    if (parsedExplicitDenied.ok && parsedExplicitAnalytics.ok) {
      expect(effectiveScope(parsedExplicitDenied.event.consent)).toBe("denied");
      expect(effectiveScope(parsedExplicitAnalytics.event.consent)).toBe("analytics");
    }
  });
});

describe("device context and privacy-gate parity", () => {
  it("parses Pixel DeviceContext and strips device.id and push_token below analytics scope", async () => {
    const p = make();
    p.page();
    await p.flush();

    const base = sent[0]!.events[0]!;
    const withDevice = {
      ...base,
      context: {
        ...base.context,
        device: { id: "dev_99", platform: "ios" as const, os_version: "19.1", app_version: "2.4.0", push_token: "apns_tok_123", push_permission: "granted" as const },
      },
    };
    expect(Event.safeParse(withDevice).success).toBe(true);

    const parsed = parseEvent(withDevice, { origin: "https://shop.example" });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.event.context.device).toMatchObject({ id: "dev_99", platform: "ios", push_token: "apns_tok_123", push_permission: "granted" });
    const gated = applyConsentGate(parsed.event, "denied");
    expect(gated.context.device).toEqual({ platform: "ios", os_version: "19.1", app_version: "2.4.0", push_permission: "granted" });
  });
});
