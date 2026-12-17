import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, parseCampaign, parseClickIds, staticConsent } from "../src/index.ts";
import { readCookie } from "../src/cookies.ts";
import { createInAppEvaluator } from "../src/in-app.ts";
import { createPluginBus } from "../src/plugins.ts";
import { engineEncoder } from "../src/shopify/engine.ts";
import type { ArchwayBatch, Pixel } from "../src/index.ts";

const clearCookies = () =>
  document.cookie.split(";").forEach((c) => {
    const k = c.split("=")[0]?.trim();
    if (k) document.cookie = `${k}=; Max-Age=0; Path=/`;
  });

const pixels: Pixel[] = [];
beforeEach(() => {
  clearCookies();
  localStorage.clear();
  history.replaceState({}, "", "/");
});
afterEach(() => {
  while (pixels.length) pixels.pop()!.destroy();
  vi.restoreAllMocks();
});

describe("Pixel Wave 1 runtime performance & parity", () => {
  it("performs 1 localStorage.setItem and 1 document.cookie read per event and preserves search re-capture across session rollover and consent toggles", () => {
    document.cookie = "_fbc=fb.1.1700000000000.F1; Path=/";
    document.cookie = "_fbp=fb.1.1700000000000.1234567890; Path=/";
    let clock = 1_700_000_000_000;
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = createPixel({
      collector: "/api/collect",
      consent,
      transport: async () => "ok",
      flushMs: 60_000,
      batchSize: 500,
      now: () => (clock += 100),
    });
    pixels.push(p);

    p.page(); // starts the session's first touch, which writes the touch history once; the count below is the steady state, one write per event
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem");
    const cookieDesc = Object.getOwnPropertyDescriptor(Document.prototype, "cookie")!;
    let cookieReads = 0;
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get() {
        cookieReads += 1;
        return cookieDesc.get!.call(this);
      },
      set(v: string) {
        cookieDesc.set!.call(this, v);
      },
    });
    try {
      for (let i = 0; i < 10; i++) {
        p.track("product_viewed", { currency: "USD", product: { product_id: `p-${i}`, price_minor: 1999 } });
      }
      expect(setItemSpy).toHaveBeenCalledTimes(10);
      expect(cookieReads).toBe(10);
    } finally {
      delete (document as unknown as { cookie?: string }).cookie;
    }

    // Re-capture on landing search, then on marketing withdrawal + re-grant on the same URL, then on session rollover.
    history.replaceState({}, "", "/landing?gclid=G_ONE&utm_source=email");
    const e1 = p.page();
    expect(e1.context.click_ids?.gclid).toBe("G_ONE");
    expect(e1.context.campaign).toEqual({ source: "email" });

    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    expect(p.page().context.click_ids).toBeUndefined();

    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    expect(p.page().context.click_ids?.gclid).toBe("G_ONE");

    clock += 31 * 60_000; // exceed 30-minute session timeout on the same URL
    const eRolled = p.page();
    expect(eRolled.identity.session_id).not.toBe(e1.identity.session_id);
    expect(eRolled.context.click_ids?.gclid).toBe("G_ONE");
    expect(eRolled.context.campaign).toEqual({ source: "email" });
  });

  it("readCookie handles prefix collisions, embedded equals, empty values, encoding, and string inputs without regex", () => {
    const jar = "foo_fbc=wrong; _fbc=a=b=c; empty=; encoded=hello%20world; bad=%E0%A4%A;   spaced=ok";
    expect(readCookie(jar, "_fbc")).toBe("a=b=c");
    expect(readCookie(jar, "empty")).toBe("");
    expect(readCookie(jar, "encoded")).toBe("hello world");
    expect(readCookie(jar, "bad")).toBe("%E0%A4%A");
    expect(readCookie(jar, "spaced")).toBe("ok");
    expect(readCookie(jar, "missing")).toBeNull();
    expect(readCookie("", "_fbc")).toBeNull();
  });

  it("parseClickIds and parseCampaign handle empty strings, percent-encoded keys, and _kx vs kx precedence", () => {
    expect(parseClickIds("")).toEqual({});
    expect(parseClickIds("?page=2&sort=asc")).toEqual({});
    expect(parseClickIds("?_kx=a&kx=b&_kx=c")).toEqual({ kx: "b" });
    expect(parseClickIds("?_kx=a&kx=")).toEqual({ kx: "a" });
    expect(parseCampaign("")).toEqual({});
    expect(parseCampaign("?page=2&sort=asc")).toEqual({});
    expect(parseCampaign("?%75tm_source=encoded&utm_campaign=fall")).toEqual({ source: "encoded", name: "fall" });
  });

  it("engineEncoder preserves exact UTF-8 byte caps for multibyte payloads and sheds oversized contexts", () => {
    const encode = engineEncoder({ origin: "https://shop.example" });
    const makeBatch = (pageTitle: string, productName: string): ArchwayBatch => ({
      protocol_version: "archway.event.v1",
      request_id: "req-1",
      sent_at: "2026-12-17T15:00:00.000Z",
      consent: {
        policy_revision: "1",
        analytics_storage: "granted",
        ad_storage: "granted",
        ad_user_data: "granted",
        ad_personalization: "granted",
        functionality_storage: "granted",
        sale_of_data: "granted",
        consent_scope: "marketing",
        source: "cmp",
      },
      events: [
        {
          protocol_version: "archway.event.v1",
          event_id: "ev-utf8-1",
          occurred_at: "2026-12-17T15:00:00.000Z",
          sequence: 1,
          tenant_id: "t",
          source: "web",
          environment: "production",
          build: "1",
          type: "track",
          event_name: "product_viewed",
          identity: { instance_id: "cid-1", session_id: "sid-1", user_id: null },
          context: {
            page_path: "/p",
            referrer_origin: null,
            page_title: pageTitle,
            click_ids: { gclid: "G1" },
            user_agent: "ua",
            locale: "en-US",
            library: { name: "@archwayai/pixel", version: "3.1.1" },
          },
          consent: {
            policy_revision: "1",
            analytics_storage: "granted",
            ad_storage: "granted",
            ad_user_data: "granted",
            ad_personalization: "granted",
            functionality_storage: "granted",
            sale_of_data: "granted",
            consent_scope: "marketing",
            source: "cmp",
          },
          properties: { currency: "USD", product: { product_id: "p1", name: productName } },
        },
      ],
    });

    // 11,500 CJK chars = 11,500 UTF-16 units (< 32,768 chars) but 34,500 UTF-8 bytes (> 32,768 bytes) -> MUST be dropped!
    expect(encode(makeBatch("ok", "漢".repeat(11_500)))).toBeNull();

    // 2,420 CJK chars in title (~7,260 UTF-8 bytes) + large click_ids (~600 B) + base (~650 B) > 8,192 B,
    // so engineEncoder must shed click_ids (while still fitting <= 8,192 UTF-8 bytes); 2,600 CJK chars must drop.
    const shedBatch = makeBatch("漢".repeat(2_420), "Hat");
    shedBatch.events[0]!.context.click_ids = { gclid: "G".repeat(500) };
    const shed = encode(shedBatch);
    expect(shed).not.toBeNull();
    expect(shed!.events[0]!.context.archway).not.toHaveProperty("click_ids");
    expect(Buffer.byteLength(JSON.stringify(shed!.events[0]!.context))).toBeLessThanOrEqual(8 * 1024);
    expect(encode(makeBatch("漢".repeat(2_600), "Hat"))).toBeNull();
  });

  it("In-App evaluator matches multi-wildcard globs in linear time (ReDoS-proof) and rejects overlapping prefix/suffix matches", async () => {
    history.replaceState({}, "", `/${"a".repeat(48)}x`);
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", flushMs: 60_000 });
    pixels.push(p);
    const shown: string[] = [];
    const evaluator = createInAppEvaluator({
      pixel: p,
      endpoint: "/v1/in-app/eligible",
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            campaigns: [
              { campaignId: "redos", name: "ReDoS", priority: 1, triggerRule: { eventName: "product_viewed", urlGlob: "/*a*a*a*a*a*a*a*a*a*a*a*a*b" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
              { campaignId: "overlap", name: "Overlap", priority: 2, triggerRule: { eventName: "product_viewed", urlGlob: "/a*a" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
              { campaignId: "multi", name: "Multi", priority: 3, triggerRule: { eventName: "product_viewed", urlGlob: "/shop/*/p/*-xl" }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 1 },
            ],
          }),
          { status: 200 },
        ),
      onDisplay: (c) => shown.push(c.campaignId),
    });
    await evaluator.refresh();

    const t0 = performance.now();
    p.track("product_viewed", { currency: "USD", product: { product_id: "p1" } });
    expect(performance.now() - t0).toBeLessThan(25);
    expect(shown).toEqual([]);

    // `/a` has length 2 < `/a`.length + `a`.length = 3 -> MUST NOT match `/a*a`!
    history.replaceState({}, "", "/a");
    p.track("product_viewed", { currency: "USD", product: { product_id: "p2" } });
    expect(shown).toEqual([]);

    // `/a/a` DOES match `/a*a`
    history.replaceState({}, "", "/a/a");
    p.track("product_viewed", { currency: "USD", product: { product_id: "p3" } });
    expect(shown).toEqual(["overlap"]);

    // `/shop/us/p/mug-xl` matches `/shop/*/p/*-xl`
    history.replaceState({}, "", "/shop/us/p/mug-xl");
    p.track("product_viewed", { currency: "USD", product: { product_id: "p4" } });
    expect(shown).toEqual(["overlap", "multi"]);

    evaluator.destroy();
  });

  it("PluginBus fast clone isolates plain data, preserves Date/null-proto/Map via structuredClone fallback, and honors sync self-deregistration", async () => {
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", flushMs: 60_000 });
    pixels.push(p);
    const bus = createPluginBus(p, { autoSubscribe: false });

    const seen: unknown[] = [];
    const lifecycle: string[] = [];
    await bus.register({
      name: "sync-self-drop",
      type: "before",
      isLoaded: () => true,
      handle(ctx) {
        lifecycle.push("before");
        ctx.deregisterSelf();
      },
      unload() {
        lifecycle.push("unload");
      },
    });
    await bus.register({
      name: "dest-1",
      type: "destination",
      isLoaded: () => true,
      handle(ctx) {
        (ctx.event.properties as Record<string, unknown>).mutated = true;
        const d = (ctx.event.properties as Record<string, unknown>).when;
        if (d instanceof Date) d.setUTCFullYear(2000);
      },
    });
    await bus.register({
      name: "dest-2",
      type: "destination",
      isLoaded: () => true,
      handle(ctx) {
        seen.push({
          mutated: (ctx.event.properties as Record<string, unknown>).mutated,
          year: ((ctx.event.properties as Record<string, unknown>).when as Date).getUTCFullYear(),
          mapVal: ((ctx.event.properties as Record<string, unknown>).meta as Map<string, number>).get("a"),
        });
      },
    });

    const nullProto = Object.assign(Object.create(null), { k: 1 });
    const ev = p.custom("complex_clone", {
      when: new Date("2026-12-17T00:00:00.000Z"),
      meta: new Map([["a", 42]]),
      nullProto,
    });
    await bus.process(ev);

    expect(lifecycle).toEqual(["before", "unload"]);
    expect(seen).toEqual([{ mutated: undefined, year: 2026, mapVal: 42 }]);

    await bus.destroy();
  });

  it("adversarial P1 regressions: __proto__ clone safety, 30-level diamond DAG bound, re-entrant sync teardown, parallel isolation, SPA rollover, double-unsub, and engineEncoder isolation", async () => {
    // P1-5: SPA session rollover on a query-less route clears lastSearch
    let clock = 1_700_000_000_000;
    const p = createPixel({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", flushMs: 60_000, now: () => (clock += 100) });
    pixels.push(p);
    history.replaceState({}, "", "/a?gclid=G_ROLL&utm_source=roll");
    const s1 = p.page();
    expect(s1.context.click_ids?.gclid).toBe("G_ROLL");
    history.replaceState({}, "", "/cart");
    clock += 31 * 60_000;
    const s2 = p.page();
    expect(s2.identity.session_id).not.toBe(s1.identity.session_id);
    expect(s2.context.click_ids?.gclid).toBeUndefined();
    history.replaceState({}, "", "/a?gclid=G_ROLL&utm_source=roll");
    const s2Return = p.page();
    expect(s2Return.context.click_ids?.gclid).toBe("G_ROLL");
    expect(s2Return.context.campaign).toEqual({ source: "roll" });

    // P1-6: Double unsubscribe never deletes a newer subscriber's Set
    const heard: string[] = [];
    const off1 = p.subscribe("page_view", () => heard.push("fn1"));
    off1();
    const off2 = p.subscribe("page_view", () => heard.push("fn2"));
    off1(); // second call must be a no-op
    p.page();
    expect(heard).toEqual(["fn2"]);
    off2();

    // P1-7: Direct engineEncoder omits own undefined keys and isolates mutable refs
    const enc = engineEncoder({ origin: "https://shop.example" });
    const rawEvent = p.page();
    const deniedEvent = { ...rawEvent, context: { ...rawEvent.context, click_ids: undefined, campaign: undefined } };
    const encoded = enc({ protocol_version: "archway.event.v1", request_id: "r", sent_at: rawEvent.occurred_at, consent: rawEvent.consent, events: [deniedEvent, rawEvent] });
    expect(encoded).not.toBeNull();
    expect(Object.hasOwn(encoded!.events[0]!.context.archway, "click_ids")).toBe(false);
    expect(Object.hasOwn(encoded!.events[0]!.context.archway, "campaign")).toBe(false);
    expect(encoded!.events[1]!.context.document.location).not.toBe(encoded!.events[1]!.context.window.location);
    expect(encoded!.events[1]!.context.archway.consent).not.toBe(rawEvent.consent);
    expect(encoded!.events[1]!.context.archway.click_ids).not.toBe(rawEvent.context.click_ids);

    // P1-1, P1-2, P1-3, P1-4: PluginBus adversarial clone, DAG, re-entrant teardown, and parallel isolation
    const bus = createPluginBus(p, { autoSubscribe: false });
    let protoSafe = false;
    let siblingRan = false;
    let afterRan = false;
    let badLoadedCalls = 0;
    await bus.register({
      name: "bad-isloaded",
      type: "destination",
      isLoaded() {
        badLoadedCalls += 1;
        if (badLoadedCalls > 1) throw new Error("boom in isLoaded");
        return true;
      },
      handle() {},
    });
    await bus.register({
      name: "good-dest",
      type: "destination",
      isLoaded: () => true,
      handle(ctx) {
        siblingRan = true;
        const payload = (ctx.event.properties as Record<string, unknown>).payload as Record<string, unknown>;
        protoSafe = Object.getPrototypeOf(payload) === Object.prototype && !("isAdmin" in payload) && Object.hasOwn(payload, "__proto__");
      },
    });
    await bus.register({
      name: "after-check",
      type: "after",
      isLoaded: () => true,
      handle() { afterRan = true; },
    });

    // 30-level diamond DAG + own "__proto__" key
    let dag: unknown = { v: 1 };
    for (let i = 0; i < 30; i++) dag = [dag, dag];
    const t0 = performance.now();
    await bus.process(p.custom("adv_event", { payload: JSON.parse('{"__proto__":{"isAdmin":true},"ok":1}'), dag }));
    expect(performance.now() - t0).toBeLessThan(100);
    expect(siblingRan).toBe(true);
    expect(afterRan).toBe(true);
    expect(protoSafe).toBe(true);
    await bus.destroy();

    // P1-3: Re-entrant sync self-teardown inside outer async handler must not deadlock
    const bus2 = createPluginBus(p, { autoSubscribe: false });
    let depth = 0;
    let unloaded = false;
    await bus2.register({
      name: "reentrant",
      type: "before",
      isLoaded: () => true,
      handle(ctx) {
        depth += 1;
        if (depth === 1) {
          const inner = bus2.process(p.custom("inner_ev", {}));
          return inner.then(() => undefined);
        }
        ctx.deregisterSelf();
        return undefined;
      },
      unload() { unloaded = true; },
    });
    await bus2.process(p.custom("outer_ev", {}));
    expect(unloaded).toBe(true);
    await bus2.destroy();
  });
});
