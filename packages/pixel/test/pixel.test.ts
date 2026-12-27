import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, NO_CONSENT, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, Pixel } from "../src/index.ts";
import { Batch, Event } from "../src/spec/schema.ts";
import type { Transport } from "../src/transport.ts";

const uuid = (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })();
let sent: ArchwayBatch[];
const transport: Transport = async (_url, body) => { sent.push(JSON.parse(body)); return "ok"; };
const clear = () => document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; });
let pixels: Pixel[] = [];
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => { const p = createPixel({ collector: "/api/collect", token: "tok", flushMs: 0, transport, newId: uuid, ...over }); pixels.push(p); return p; };
const events = () => sent.flatMap((b) => b.events);

beforeEach(() => { sent = []; clear(); localStorage.clear(); history.replaceState({}, "", "/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; });

describe("verbs", () => {
  it("every verb produces an event that satisfies the published schema", async () => {
    const p = make({ consent: staticConsent(true), tenantId: "shop-1", build: "b1" });
    p.page({ name: "Home" });
    p.track("product_viewed", { product: { product_id: "gid://shopify/Product/1", name: "Hat", price_minor: 1999 }, currency: "USD" });
    p.track("purchase_observed", { conversion_key: "order:1001", order_id: "1001", currency: "USD", value_minor: 2500, products: [{ product_id: "p1", quantity: 1 }] });
    p.custom("custom_thing", { anything: 1 });
    p.identify("user-1", { plan: "pro" });
    p.alias("user-2", "user-1");
    p.group("acme", { seats: 3 });
    await p.flush();
    expect(events().map((e) => e.type)).toEqual(["page", "track", "track", "track", "identify", "alias", "group"]);
    for (const e of events()) expect(() => Event.parse(e)).not.toThrow();
    for (const b of sent) expect(() => Batch.parse(b)).not.toThrow();
  });

  it("numbers events within the session from 1 and carries the user after identify", async () => {
    const p = make({ consent: staticConsent(true) });
    const a = p.page();
    p.identify("u1");
    const c = p.custom("custom", {});
    expect([a.sequence, c.sequence]).toEqual([1, 3]);
    expect(a.identity.user_id).toBeNull();
    expect(c.identity.user_id).toBe("u1");
  });

  it("refuses a server-only event", () => {
    const p = make({ consent: staticConsent(true) });
    expect(() => (p.track as (n: string, props: object) => unknown)("refund_issued", {})).toThrow(/server/);
  });

  it("gives subscribers each event at once, by name and as all_events, and one failing subscriber stops nothing", () => {
    const p = make({ consent: staticConsent(true) }); // consent is known: before that, subscribers wait (see subscriber-consent.test.ts)
    const seen: string[] = [];
    p.subscribe("all_events", (e) => seen.push(`all:${e.event_name}`));
    p.subscribe("page_view", (e) => seen.push(`page:${e.event_name}`));
    p.subscribe("page_view", () => { throw new Error("boom"); });
    const off = p.subscribe("custom", () => seen.push("custom"));
    off();
    const rethrown = vi.spyOn(globalThis, "queueMicrotask").mockImplementation(() => {}); // a subscriber's error is rethrown on a microtask
    p.page();
    p.custom("custom", {});
    expect(rethrown).toHaveBeenCalledTimes(1);
    rethrown.mockRestore();
    expect(seen).toEqual(["page:page_view", "all:page_view", "all:custom"]);
  });
});

describe("consent gating", () => {
  it("holds events while the answer is unknown, sends them after a yes, with capture-time consent kept and the releasing consent on the batch", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    p.page();
    p.custom("custom", {});
    await p.flush();
    expect(sent).toHaveLength(0);
    expect(p.pending).toBe(2);
    expect(document.cookie).not.toContain("_archway_cid"); // nothing stored before the answer
    expect(localStorage.length).toBe(0);
    consent.set({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp", region: "DE" });
    await p.flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]!.consent).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", consent_scope: "analytics", region: "DE", source: "cmp" });
    const [first] = sent[0]!.events;
    expect(first!.consent).toMatchObject({ analytics_storage: "unknown", consent_scope: "unknown" });
    expect(document.cookie).toContain("_archway_cid=");
  });

  it("empties the queue and sends nothing after a no", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    p.page();
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" });
    p.page();
    await p.flush();
    expect(p.pending).toBe(0);
    expect(sent).toHaveLength(0);
    expect(document.cookie).not.toContain("_archway_cid");
  });

  it("emits a consent_changed event when the answer changes after start, not at start", async () => {
    const consent = manualConsent({ decided: true, categories: { ...NO_CONSENT, analytics: true }, source: "cmp" });
    const p = make({ consent });
    await p.flush();
    expect(events().filter((e) => e.type === "consent")).toHaveLength(0);
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    await p.flush();
    expect(events().filter((e) => e.type === "consent")).toHaveLength(1);
  });

  describe("Global Privacy Control caps every consent source the same way (review M2)", () => {
    const setGpc = (on: boolean) => Object.defineProperty(navigator, "globalPrivacyControl", { value: on, configurable: true });
    afterEach(() => { delete (navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl; });
    const cases: [string, () => ReturnType<typeof staticConsent>][] = [
      ["staticConsent(true)", () => staticConsent(true)],
      ["manualConsent(decided, all)", () => manualConsent({ decided: true, categories: ALL_CONSENT, source: "static" })],
    ];
    for (const [label, source] of cases) {
      it(`${label} under GPC: no ad_storage, no sale, no click ids, no Meta cookies`, async () => {
        setGpc(true);
        history.replaceState({}, "", "/?gclid=G1&fbclid=F1");
        const p = make({ consent: source() });
        const e = p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
        await p.flush();
        expect(e.consent).toMatchObject({ analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied", sale_of_data: "denied", consent_scope: "analytics", gpc: true });
        expect(e.context.click_ids).toBeUndefined();
        expect(p.consent.categories).toMatchObject({ analytics: true, marketing: false, saleOfData: false });
        expect(document.cookie).not.toContain("_fbc");
        expect(document.cookie).not.toContain("_fbp");
        expect(JSON.stringify(sent)).not.toContain("G1");
      });
      it(`${label} without GPC is unchanged`, () => {
        setGpc(false);
        const p = make({ consent: source() });
        expect(p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" }).consent).toMatchObject({ ad_storage: "granted", sale_of_data: "granted", consent_scope: "marketing" });
      });
    }
  });

  it("treats GPC and a sale-of-data opt-out as a cap: no ad_user_data, scope analytics, no click ids", async () => {
    history.replaceState({}, "", "/?gclid=G1&fbclid=F1&utm_source=news");
    const p = make({ consent: staticConsent(true) });
    const withGpc = make({ consent: manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp", gpc: true }) });
    const e = withGpc.page();
    expect(e.consent).toMatchObject({ ad_storage: "denied", ad_user_data: "denied", sale_of_data: "denied", consent_scope: "analytics", gpc: true });
    expect(e.context.click_ids).toBeUndefined();
    expect(e.context.campaign).toEqual({ source: "news" });
    expect(p.page().context.click_ids).toMatchObject({ gclid: "G1", fbclid: "F1" });
  });
});

describe("first-party identity and click ids", () => {
  it("uses the server-set _archway_cid cookie as instance_id", () => {
    document.cookie = "_archway_cid=server-cid-1; Path=/";
    const p = make({ consent: staticConsent(true) });
    expect(p.page().identity.instance_id).toBe("server-cid-1");
    expect(p.clientId).toBe("server-cid-1");
  });

  it("captures click ids, builds _fbc and _fbp, keeps them for later pages, and lets a newer value of an id replace the older one", () => {
    history.replaceState({}, "", "/landing?gclid=G1&ttclid=T1&fbclid=F1&epik=E1&ScCid=S1&gbraid=GB&wbraid=WB");
    const p = make({ consent: staticConsent(true), now: () => 1_700_000_000_000 });
    const a = p.page();
    expect(a.context.click_ids).toMatchObject({ gclid: "G1", ttclid: "T1", fbclid: "F1", epik: "E1", sccid: "S1", gbraid: "GB", wbraid: "WB", fbc: "fb.1.1700000000000.F1" });
    expect(a.context.click_ids?.fbp).toMatch(/^fb\.1\.1700000000000\.\d{10}$/);
    history.replaceState({}, "", "/next?gclid=OTHER");
    const b = p.page().context.click_ids;
    expect(b?.gclid).toBe("OTHER");
    expect(b?.ttclid).toBe("T1"); // the other keys stay
  });

  it("sanitizes the route and referrer: no query string, only the referrer origin", () => {
    history.replaceState({}, "", "/p/x?secret=1#frag");
    const e = make({ consent: staticConsent(true) }).page();
    expect(e.context.page_path).toBe("/p/x");
    expect(JSON.stringify(e.context)).not.toContain("secret");
  });
});

describe("transport", () => {
  it("splits a large queue into batches of at most batchSize, in order", async () => {
    const p = make({ consent: staticConsent(true), batchSize: 3 });
    for (let i = 0; i < 7; i++) p.custom("custom", { i });
    await p.flush();
    expect(sent.map((b) => b.events.length)).toEqual([3, 3, 1]);
    expect(events().map((e) => (e.properties as { i: number }).i)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it("keeps events and the same event_ids when the collector is down, and sends them on the next flush", async () => {
    let up = false;
    const flaky: Transport = async (_u, body) => { if (!up) return "retry"; sent.push(JSON.parse(body)); return "ok"; };
    const p = make({ consent: staticConsent(true), transport: flaky });
    const e = p.page();
    await p.flush();
    expect(p.pending).toBe(1);
    up = true;
    await p.flush();
    expect(events().map((x) => x.event_id)).toEqual([e.event_id]);
  });

  it("an encoder that throws for one event loses only that event (review M4)", async () => {
    const encode = (b: ArchwayBatch) => { if (b.events.some((e) => e.event_name === "boom")) throw new Error("bad event"); return b; };
    const p = make({ consent: staticConsent(true), encode, flushMs: 60_000, batchSize: 100 });
    p.page(); p.track("lead_submitted", {}); p.custom("boom", {}); p.track("lead_submitted", {}); // `boom` stands in for an event the encoder cannot take
    await p.flush();
    expect(p.pending).toBe(0);
    expect(events().map((e) => e.event_name)).toEqual(["page_view", "lead_submitted", "lead_submitted"]);
  });

  it("drops a batch the collector refuses for good", async () => {
    const p = make({ consent: staticConsent(true), transport: async () => "drop" });
    p.page();
    await p.flush();
    expect(p.pending).toBe(0);
  });

  it("lets an encoder reshape the body or send nothing", async () => {
    const bodies: unknown[] = [];
    const p = make({ consent: staticConsent(true), encode: (b) => (b.events.length > 1 ? null : { n: b.events.length }), transport: async (_u, body) => { bodies.push(JSON.parse(body)); return "ok"; } });
    p.page();
    await p.flush();
    p.page(); p.page();
    await p.flush();
    expect(bodies).toEqual([{ n: 1 }]);
  });
});

describe("consent reading from window.Shopify.customerPrivacy", () => {
  const install = (over: Record<string, unknown>) => { (window as unknown as { Shopify: unknown }).Shopify = { customerPrivacy: { analyticsProcessingAllowed: () => true, marketingAllowed: () => false, preferencesProcessingAllowed: () => false, saleOfDataAllowed: () => true, shouldShowBanner: () => false, ...over } }; };
  afterEach(() => { delete (window as unknown as { Shopify?: unknown }).Shopify; });

  it.each([
    ["USCA", "US-CA"], ["IEL", "IE-L"], ["GBENG", "GB-ENG"], ["AUACT", "AU-ACT"], ["MXCMX", "MX-CMX"],
    ["FR75", "FR-75"], ["GBW1A", "GB-W1A"],
    ["US-CA", "US-CA"], ["GB-ENG", "GB-ENG"], ["IE-L", "IE-L"],
    ["US", "US"], ["GB", "GB"], ["IE", "IE"], ["DE", "DE"],
    ["usca", "usca"], ["GBeng", "GBeng"], ["1EAB", "1EAB"], ["US*", "US*"], ["USABCD", "USABCD"], ["", undefined],
  ])("reads Shopify region %j as %j", async (input, expected) => {
    const { shopifyConsent } = await import("../src/consent.ts");
    install({ getRegion: () => input });
    expect(shopifyConsent().read().region).toBe(expected);
  });

  it("prefers the CMP's archwayRegion", async () => {
    const { shopifyConsent } = await import("../src/consent.ts");
    install({ getRegion: () => "USCA", archwayRegion: "US-NY", archwayCmp: true });
    expect(shopifyConsent().read()).toMatchObject({ region: "US-NY", source: "cmp" });
  });

  it("is undecided while an opt-in banner waits, and treats a throwing API as no signal", async () => {
    const { shopifyConsent } = await import("../src/consent.ts");
    install({ analyticsProcessingAllowed: () => false, shouldShowBanner: () => true });
    expect(shopifyConsent().read().decided).toBe(false);
    install({ analyticsProcessingAllowed: () => { throw new Error("cmp broke"); } });
    expect(shopifyConsent().read()).toMatchObject({ decided: false, categories: { analytics: false } });
  });
});

describe("withdrawal", () => {
  it("stops sending and drops what is queued when the visitor withdraws after accepting", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    p.custom("custom", { n: 1 });
    await p.flush();
    expect(events().map((e) => e.event_name)).toContain("custom");
    const before = events().length;

    p.custom("custom", { n: 2 }); // queued, not yet sent
    consent.set({ decided: true, categories: NO_CONSENT, source: "cmp" }); // the visitor withdraws
    p.custom("custom", { n: 3 });
    await p.flush();
    expect(events()).toHaveLength(before);
    expect(p.pending).toBe(0);
  });
});

describe("withdrawal and failure edges", () => {
  const granted = (over: Partial<typeof ALL_CONSENT> = {}) => ({ decided: true, categories: { ...ALL_CONSENT, ...over }, source: "cmp" as const });

  it("one event that cannot be serialised does not stop later sends", async () => {
    const p = make({ consent: staticConsent(true) });
    const cyc: Record<string, unknown> = {}; cyc.self = cyc;
    p.custom("custom", { cyc });
    await p.flush();
    p.custom("custom", { ok: true });
    await p.flush();
    expect(events().map((e) => e.properties)).toEqual([{ ok: true }]);
  });

  it("withdrawing marketing removes click ids from queued events and stored session", async () => {
    history.replaceState({}, "", "/?gclid=abc");
    const consent = manualConsent(granted());
    const p = make({ consent, flushMs: 60_000 });
    const e = p.custom("custom", {});
    expect(e.context.click_ids).toMatchObject({ gclid: "abc" });
    consent.set(granted({ marketing: false }));
    await p.flush();
    expect(events().every((x) => !x.context.click_ids)).toBe(true);
    expect(localStorage.getItem("archway_session") ?? "").not.toContain("abc");
  });

  it("withdrawing analytics removes the stored session and an id the library created, and later landing does not store a click id", async () => {
    const consent = manualConsent(granted());
    const p = make({ consent });
    p.custom("custom", {});
    expect(document.cookie).toContain("_archway_cid");
    expect(localStorage.getItem("archway_session")).not.toBeNull();
    consent.set(granted({ analytics: false, marketing: false }));
    expect(localStorage.getItem("archway_session")).toBeNull();
    expect(document.cookie).not.toContain("_archway_cid");
    history.replaceState({}, "", "/?gclid=zzz");
    p.custom("custom", {});
    expect(localStorage.getItem("archway_session")).toBeNull();
  });

  describe("withdrawal removes every identifier the pixel can have written, including on earlier pages (review H1)", () => {
    const cookieNames = () => document.cookie.split(";").map((c) => c.split("=")[0]!.trim()).filter(Boolean).sort();
    const identifiers = ["_archway_cid", "_fbc", "_fbp"];
    /** Page 1 accepts and writes the cookies; page 2 is a new pixel on the same cookies and storage. */
    const twoPages = () => {
      history.replaceState({}, "", "/?fbclid=CLICK1&gclid=G1");
      const first = make({ consent: staticConsent(true) });
      first.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
      expect(cookieNames()).toEqual(expect.arrayContaining(identifiers));
      first.destroy();
      history.replaceState({}, "", "/page-2");
      const consent = manualConsent(granted());
      const second = make({ consent });
      second.page();
      return { consent, second };
    };

    it("accept on page 1, withdraw analytics on page 2: _archway_cid, _fbc, _fbp and the stored session are all gone", () => {
      const { consent } = twoPages();
      expect(cookieNames()).toEqual(expect.arrayContaining(identifiers));
      consent.set(granted({ analytics: false, marketing: false }));
      for (const name of identifiers) expect(cookieNames()).not.toContain(name);
      expect(localStorage.getItem("archway_session")).toBeNull();
    });

    it("withdrawing only marketing on page 2 removes _fbc and _fbp and keeps _archway_cid", () => {
      const { consent } = twoPages();
      consent.set(granted({ marketing: false }));
      expect(cookieNames()).not.toContain("_fbc");
      expect(cookieNames()).not.toContain("_fbp");
      expect(cookieNames()).toContain("_archway_cid");
    });

    it("a page that loads already withdrawn removes what an earlier page left", () => {
      history.replaceState({}, "", "/?fbclid=CLICK1");
      make({ consent: staticConsent(true) }).page();
      expect(cookieNames()).toEqual(expect.arrayContaining(identifiers));
      make({ consent: manualConsent({ decided: true, categories: NO_CONSENT, source: "cmp" }) });
      for (const name of identifiers) expect(cookieNames()).not.toContain(name);
    });

    it("keeps _archway_cid only when the server marked it as its own", () => {
      document.cookie = "_archway_cid=server-cid; Path=/";
      document.cookie = "_archway_cid_server=1; Path=/";
      const consent = manualConsent(granted());
      const p = make({ consent });
      p.page();
      expect(p.clientId).toBe("server-cid");
      consent.set(granted({ analytics: false, marketing: false }));
      expect(cookieNames()).toContain("_archway_cid");
      expect(cookieNames()).toContain("_archway_cid_server");
    });

    it("an _archway_cid with no server marker is the pixel's to remove, even when it was there at startup", () => {
      document.cookie = "_archway_cid=written-on-an-earlier-page; Path=/";
      const consent = manualConsent(granted());
      make({ consent }).page();
      consent.set(granted({ analytics: false, marketing: false }));
      expect(cookieNames()).not.toContain("_archway_cid");
    });
  });

  it("under GPC the click ids are not stored", () => {
    history.replaceState({}, "", "/?gclid=gp");
    const consent = manualConsent({ ...granted(), gpc: true });
    const p = make({ consent });
    const e = p.custom("custom", {});
    expect(e.context.click_ids).toBeUndefined();
    expect(localStorage.getItem("archway_session") ?? "").not.toContain("gp");
  });

  it("an undecided source that reports marketing true grants nothing", () => {
    const p = make({ consent: manualConsent({ decided: false, categories: { ...ALL_CONSENT, analytics: false }, source: "shopify" }) });
    const e = p.custom("custom", {});
    expect(e.consent).toMatchObject({ ad_storage: "unknown", analytics_storage: "unknown" });
    expect(document.cookie).not.toContain("_fbp");
  });
});

describe("archway.event.v1 convergence", () => {
  it("supports screen(), browser messaging events, and experiment_exposed against the published schema", async () => {
    const p = make({ consent: staticConsent(true) });
    p.screen({ name: "Inbox", category: "Account" });
    p.track("experiment_exposed", { experiment_id: "exp_1", variant_id: "holdout", is_holdout: true });
    p.track("message_impression", { channel: "in_app", message_id: "msg_1", campaign_id: "cmp_1" });
    p.track("message_clicked", { channel: "in_app", message_id: "msg_1", url: "https://shop.example/vip" });
    p.track("message_dismissed", { channel: "in_app", message_id: "msg_1", reason: "closed" });
    await p.flush();
    expect(events().map((e) => [e.type, e.event_name])).toEqual([
      ["screen", "screen_view"],
      ["track", "experiment_exposed"],
      ["track", "message_impression"],
      ["track", "message_clicked"],
      ["track", "message_dismissed"],
    ]);
    for (const e of events()) expect(() => Event.parse(e)).not.toThrow();
    for (const b of sent) expect(() => Batch.parse(b)).not.toThrow();
  });

  it("refuses poison-ID sentinels in identify() and alias() without corrupting identity.user_id", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = make({ consent: staticConsent(true), environment: "test" });
    for (const bad of ["null", "undefined", "anonymous", "0", "00000000-0000-0000-0000-000000000000", "   "]) {
      const r = p.identify(bad);
      expect(r.sequence).toBe(0);
    }
    expect(p.alias("null").sequence).toBe(0);
    expect(p.pending).toBe(0);
    expect(p.page().identity.user_id).toBeNull();
    p.identify("cust_42");
    p.identify("undefined");
    expect(p.alias("cust_99", "null").sequence).toBe(0);
    expect(p.alias("cust_99", "   ").sequence).toBe(0);
    expect(p.page().identity.user_id).toBe("cust_42");
    const aliased = p.alias("cust_99");
    expect(aliased.sequence).toBeGreaterThan(0);
    expect(aliased.properties).toEqual({ previous_id: "cust_42" });
    expect(p.page().identity.user_id).toBe("cust_99");

    // A poisoned implicit client-ID cookie (`_archway_cid=null`) must also be refused on implicit alias() without mutating user_id.
    document.cookie = "_archway_cid=null; Path=/";
    const pPoison = make({ consent: staticConsent(true), environment: "test" });
    expect(pPoison.alias("cust_fresh").sequence).toBe(0);
    expect(pPoison.page().identity.user_id).toBeNull();
    await p.flush();
    expect(events().map((e) => e.event_name)).toEqual(["page_view", "identify", "page_view", "alias", "page_view"]);
    warn.mockRestore();
  });
});
