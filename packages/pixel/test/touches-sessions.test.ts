import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, Pixel } from "../src/index.ts";
import { createIdentity } from "../src/identity.ts";
import { Event } from "../src/spec/schema.ts";

const MIN = 60_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = 1_700_000_000_000;
let sent: ArchwayEvent[] = [];
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const transport = async (_u: string, body: string) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok" as const; };
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport, newId: uuid, now: () => clock, consent: staticConsent(true), ...over });
  pixels.push(p);
  return p;
};
const go = (url: string) => { history.replaceState({}, "", url); clock += 1000; };
const visit = (p: Pixel, url: string): ArchwayEvent => { go(url); return p.page(); };
const setReferrer = (v: string) => Object.defineProperty(document, "referrer", { configurable: true, get: () => v });
const id = (doc: Document = document) => createIdentity({ doc, now: () => clock, sessionMs: 30 * MIN, newId: uuid });
const stored = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null");
const adIds = (list: readonly { campaign?: { ad_id?: string } }[]) => list.map((t) => t.campaign?.ad_id);

beforeEach(() => { n = 0; clock = 1_700_000_000_000; sent = []; document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); localStorage.clear(); history.replaceState({}, "", "/"); setReferrer(""); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; delete (document as unknown as { referrer?: string }).referrer; });

describe("two tabs share one storage", () => {
  const tab = (ad: string, marketing = false) => { const t = id(); t.touch(); t.capture({ clickIds: {}, campaign: { ad_id: ad } }); t.persist(marketing); return t; };

  it("a second tab's touch is not lost, and the newest inserted touch is the session's", () => {
    const tab1 = tab("adA");
    clock += 1000;
    const tab2 = tab("adB");
    clock += 1000;
    tab1.touch(); tab1.nextSequence(); // tab 1 views another page, with no parameters
    expect(tab1.session.touch!.campaign.ad_id).toBe("adB");
    clock += 1000;
    tab1.capture({ clickIds: {}, campaign: { ad_id: "adC" } });
    expect(adIds(stored("archway_session").touches)).toEqual(["adA", "adB", "adC"]);
    const tab3 = id(); tab3.persist(false); // another page load
    expect(tab3.session.touch!.campaign.ad_id).toBe("adC");
    expect(adIds(tab3.touches)).toEqual(["adC", "adB", "adA"]);
    expect(tab2.session.touch!.campaign.ad_id).toBe("adC");
  });

  it("without a newer touch elsewhere, a tab's own touch stays the session's", () => {
    const tab1 = tab("adA");
    clock += 1000; tab1.touch(); tab1.nextSequence();
    expect(tab1.session.touch!.campaign.ad_id).toBe("adA");
  });
});

describe("consent that arrives late", () => {
  const firstPage = () => { const p = make(); const e = visit(p, "/landing?utm_source=meta&ad_id=ad1"); p.destroy(); clock += MIN; return e; };

  it("an event queued before the answer carries the stored session's touch, not a discarded one", async () => {
    const first = firstPage();
    const consent = manualConsent();
    const p = make({ consent });
    const queued = visit(p, "/products/hat");
    expect(queued.context.campaign).toBeUndefined(); // what the page knew before the answer
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    await p.flush();
    const e = sent.find((x) => x.event_id === queued.event_id)!;
    expect(e.context.touch!.id).toBe(first.context.touch!.id);
    expect(e.context.campaign).toEqual({ source: "meta", ad_id: "ad1" });
    expect(() => Event.parse(e)).not.toThrow();
    expect(p.touches).toHaveLength(1);
  });

  it("the ad URL loaded again before the answer sends one touch id, the stored one", async () => {
    const first = firstPage();
    const consent = manualConsent();
    const p = make({ consent });
    visit(p, "/landing?utm_source=meta&ad_id=ad1");
    visit(p, "/landing?utm_source=meta&ad_id=ad1");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    visit(p, "/landing?utm_source=meta&ad_id=ad1");
    await p.flush();
    expect(new Set(sent.map((e) => e.context.touch?.id))).toEqual(new Set([first.context.touch!.id]));
    expect(p.touches).toHaveLength(1);
  });

  it("a different ad clicked before the answer is a new touch and keeps its own id", async () => {
    const first = firstPage();
    const consent = manualConsent();
    const p = make({ consent });
    const b = visit(p, "/landing?ad_id=ad2");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    await p.flush();
    expect(sent.find((x) => x.event_id === b.event_id)!.context.touch!.id).toBe(b.context.touch!.id);
    expect(adIds(p.touches)).toEqual(["ad2", "ad1"]);
    expect(p.touches[1]!.id).toBe(first.context.touch!.id);
  });
});

describe("a denied answer captures nothing", () => {
  it("with analytics denied there is no touch, and a later grant starts from that moment", () => {
    const consent = manualConsent({ decided: true, categories: { ...ALL_CONSENT, analytics: false, marketing: false }, source: "cmp" });
    const p = make({ consent });
    visit(p, "/?ad_id=adDenied&gclid=GDENIED");
    expect(p.touches).toEqual([]);
    go("/plain");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const e = visit(p, "/plain");
    expect(e.context.campaign).toBeUndefined();
    expect(e.context.click_ids?.gclid).toBeUndefined();
    expect(adIds(p.touches)).toEqual([undefined]);
    expect(localStorage.getItem("archway_session")).not.toContain("adDenied");
    expect(localStorage.getItem("archway_session")).not.toContain("GDENIED");
  });

  it("with marketing withdrawn on the ad URL, its click ids are not read again, and a later grant does not send them", () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = make({ consent });
    visit(p, "/?ad_id=a1&gclid=GWITHDRAWN");
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    go("/plain");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const e = visit(p, "/plain");
    expect(e.context.click_ids?.gclid).toBeUndefined();
    expect(localStorage.getItem("archway_session")).not.toContain("GWITHDRAWN");
    expect(localStorage.getItem("archway_session")).not.toContain("GWITHDRAWN");
    expect(p.touches[0]!.click_ids).toEqual({});
  });

  it("click ids kept in memory before the answer are dropped when the answer is no marketing, and do not come back", () => {
    const consent = manualConsent();
    const p = make({ consent });
    visit(p, "/?ad_id=a1&gclid=GUNKNOWN");
    expect(p.touches[0]!.click_ids).toEqual({}); // not marketing yet: not exposed
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    go("/plain");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    expect(visit(p, "/plain").context.click_ids?.gclid).toBeUndefined();
    expect(localStorage.getItem("archway_session")).not.toContain("GUNKNOWN");
  });
});

describe("no signature of the click ids is stored", () => {
  it("the stored session holds no hash of the URL, and a changed value that once collided is a new touch", () => {
    const p = make({ consent: staticConsent({ analytics: true }) });
    visit(p, "/?utm_source=x&utm_content=Aa&gclid=SIGSECRET");
    expect(Object.keys(stored("archway_session")).sort()).toEqual(["clickIds", "id", "last", "seq", "touches"]);
    expect(localStorage.getItem("archway_session")).not.toContain("SIGSECRET");
    visit(p, "/?utm_source=x&utm_content=BB"); // "Aa" and "BB" have the same 31-multiplier hash
    expect(p.touches).toHaveLength(2);
  });

  it("with marketing, a different click id on the same campaign is a new touch; without it, the same campaign is not", () => {
    const m = make();
    visit(m, "/?utm_source=x&gclid=G1");
    visit(m, "/?utm_source=x&gclid=G1");
    visit(m, "/?utm_source=x&gclid=G2");
    expect(m.touches.map((t) => t.click_ids.gclid)).toEqual(["G2", "G1"]);
    m.destroy(); localStorage.clear();
    const n2 = make({ consent: staticConsent({ analytics: true }) });
    visit(n2, "/?utm_source=x&gclid=G1");
    visit(n2, "/?utm_source=x&gclid=G2");
    expect(n2.touches).toHaveLength(1);
  });

  it("a landing URL that loses its click id afterwards (the site cleans it) is not a new touch, and keeps the click id", () => {
    const p = make();
    const a = visit(p, "/?utm_source=x&gclid=G1");
    expect(visit(p, "/?utm_source=x").context.touch!.id).toBe(a.context.touch!.id);
    expect(p.touches).toHaveLength(1);
    expect(p.touches[0]!.click_ids).toEqual({ gclid: "G1" });
    visit(p, "/?utm_source=x&gclid=G2"); // a click id that is new needs an equal campaign and equal click ids
    expect(p.touches.map((t) => t.click_ids.gclid)).toEqual(["G2", "G1"]);
  });
});

describe("the referrer belongs to the first touch of a page load", () => {
  it("a later touch in the same page load has no referrer", () => {
    const p = make();
    setReferrer("https://www.example-search.test/results");
    const a = visit(p, "/?ad_id=a1");
    const b = visit(p, "/?ad_id=a2");
    expect(a.context.touch!.referrer_origin).toBe("https://www.example-search.test");
    expect(b.context.touch!.referrer_origin).toBeNull();
  });

  it("a page of the same registrable domain inside cookieDomain is the shop's own", () => {
    const doc = { cookie: "", referrer: "https://www.example.test/x", location: { hostname: "checkout.example.test", pathname: "/c", protocol: "https:" } } as unknown as Document;
    const own = createIdentity({ doc, now: () => clock, sessionMs: 30 * MIN, cookieDomain: ".example.test", newId: uuid });
    own.capture({ clickIds: {}, campaign: {} });
    expect(own.session.touch!.referrer_origin).toBeNull();
    const other = createIdentity({ doc, now: () => clock, sessionMs: 30 * MIN, newId: uuid }); // no cookieDomain: another host
    other.capture({ clickIds: {}, campaign: {} });
    expect(other.session.touch!.referrer_origin).toBe("https://www.example.test");
    const outside = createIdentity({ doc: { ...doc, referrer: "https://www.elsewhere.test/" } as unknown as Document, now: () => clock, sessionMs: 30 * MIN, cookieDomain: "example.test", newId: uuid });
    outside.capture({ clickIds: {}, campaign: {} });
    expect(outside.session.touch!.referrer_origin).toBe("https://www.elsewhere.test");
  });
});

describe("damaged stored data never makes an event the schema refuses", () => {
  it("drops a touch with a bad time, id or campaign, and cleans the rest", () => {
    const good = { id: "good1", at: new Date(clock - 1000).toISOString(), landing_path: "/g", referrer_origin: null, campaign: { ad_id: "adGood", source: "s" }, click_ids: { gclid: "GG" } };
    const history = [
      { ...good, id: "bad-at", at: "yesterday" },
      { ...good, id: "bad at id" },
      { ...good, id: "obj-ad", campaign: { ad_id: { x: 1 } } },
      { ...good, id: "mixed", campaign: { ad_id: "{{ad.id}}", source: ["a"], medium: "m" }, click_ids: { gclid: { x: 1 }, ttclid: "TT", fbc: "not-a-url-id" } },
      { ...good, id: "bad-path", landing_path: 5 },
      good,
    ];
    localStorage.setItem("archway_session", JSON.stringify({ id: "s-ok", last: clock, seq: 1, clickIds: { gclid: { x: 1 } }, touches: history.map((t) => ({ ...t, sid: "s-ok" })) }));
    const p = make();
    const e = visit(p, "/");
    expect(() => Event.parse(e)).not.toThrow();
    for (const t of p.touches) {
      expect(typeof t.at).toBe("string");
      expect(Object.values(t.campaign).every((v) => typeof v === "string")).toBe(true);
    }
    expect(p.touches.map((t) => t.id)).toContain("good1");
    expect(p.touches.find((t) => t.id === "mixed")).toMatchObject({ campaign: { medium: "m" }, click_ids: { ttclid: "TT" } });
    expect(p.touches.map((t) => t.id)).not.toEqual(expect.arrayContaining(["bad-at"]));
    expect(p.touches.map((t) => t.id)).not.toContain("bad at id");
    expect(p.touches.find((t) => t.id === "obj-ad")!.campaign).toEqual({});
    expect(e.identity.session_id).toBe("s-ok");
    localStorage.setItem("archway_session", JSON.stringify({ id: "bad session id!", last: clock, seq: 1, clickIds: {}, touches: [] }));
    expect(make().page().identity.session_id).not.toBe("bad session id!");
  });

  it("a stored session with a bad touch is adopted without it, and the event passes the schema", () => {
    localStorage.setItem("archway_session", JSON.stringify({ id: "s-ok", last: clock, seq: 2, clickIds: { gclid: "OK", ttclid: { x: 1 } }, touch: { id: "t", at: "2026-01-01", landing_path: "/" } }));
    const p = make();
    const e = visit(p, "/");
    expect(e.identity.session_id).toBe("s-ok");
    expect(e.context.click_ids).toMatchObject({ gclid: "OK" });
    expect(e.context.click_ids).not.toHaveProperty("ttclid");
    expect(() => Event.parse(e)).not.toThrow();
  });
});

describe("stale sessions, insertion order and click id cleanup", () => {
  it("a stored session older than the session timeout is not adopted", () => {
    localStorage.setItem("archway_session", JSON.stringify({ id: "stale-session", last: clock - 31 * MIN, seq: 9, clickIds: { gclid: "STALE" }, touch: null }));
    const p = make();
    const e = visit(p, "/");
    expect(e.identity.session_id).not.toBe("stale-session");
    expect(e.sequence).toBe(1);
    expect(e.context.click_ids?.gclid).toBeUndefined();
  });

  it("the history keeps the order the touches were inserted in, whatever their times", () => {
    const old = (i: number) => ({ id: `old${i}`, sid: "s-old", at: new Date(clock - i * 86_400_000).toISOString(), landing_path: "/", referrer_origin: null, campaign: { ad_id: `old${i}` }, click_ids: {} });
    localStorage.setItem("archway_session", JSON.stringify({ id: "s-old", last: clock, seq: 1, clickIds: {}, touches: [old(3), old(1), old(5), old(2)] })); // stored out of time order
    const p = make();
    visit(p, "/?ad_id=fresh");
    expect(adIds(p.touches)).toEqual(["fresh", "old2", "old5", "old1", "old3"]);
    expect(adIds(stored("archway_session").touches)).toEqual(["old3", "old1", "old5", "old2", "fresh"]);
  });

  it("withdrawing marketing empties every copy of the click ids, so a later grant cannot bring them back", () => {
    const a = id();
    a.touch(); a.capture({ clickIds: { gclid: "GMEM" }, campaign: { ad_id: "a1" } });
    a.persist(true);
    expect(a.session.clickIds).toEqual({ gclid: "GMEM" });
    a.persist(false);
    expect(a.session.clickIds).toEqual({});
    expect(a.session.touch!.click_ids).toEqual({});
    a.persist(true); // marketing granted again on a page that no longer has the URL's click ids
    expect(localStorage.getItem("archway_session")).not.toContain("GMEM");
    expect(a.touches[0]!.click_ids).toEqual({});
    localStorage.clear();
    const b = id();
    b.touch(); b.capture({ clickIds: { gclid: "GPRE" }, campaign: {} }); // before the answer: kept in memory
    expect(b.touches[0]!.click_ids).toEqual({});
    b.persist(false);
    expect(b.session.clickIds).toEqual({});
    expect(b.session.touch!.click_ids).toEqual({});
    b.persist(true);
    expect(localStorage.getItem("archway_session")).not.toContain("GPRE");
  });
});
