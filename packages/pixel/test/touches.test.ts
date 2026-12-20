import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayEvent, Pixel } from "../src/index.ts";
import { createIdentity } from "../src/identity.ts";
import { Event } from "../src/spec/schema.ts";

const DAY = 86_400_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = 1_700_000_000_000;
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => { const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport: async () => "ok", newId: uuid, now: () => clock, consent: staticConsent(true), ...over }); pixels.push(p); return p; };
const visit = (p: Pixel, url: string): ArchwayEvent => { history.replaceState({}, "", url); clock += 1000; return p.page(); };
const clearCookies = () => document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; });
const stored = () => JSON.parse(localStorage.getItem("archway_session") ?? "null");
const setReferrer = (v: string) => Object.defineProperty(document, "referrer", { configurable: true, get: () => v });

beforeEach(() => { n = 0; clock = 1_700_000_000_000; clearCookies(); localStorage.clear(); history.replaceState({}, "", "/"); setReferrer(""); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; delete (document as unknown as { referrer?: string }).referrer; });

describe("touches", () => {
  it("two ad clicks in one session are two whole touches, with no field mixed between them", () => {
    const p = make();
    const a = visit(p, "/landing?utm_source=meta&utm_medium=cpc&ad_id=ad1&adset_id=set1&gclid=G1");
    const b = visit(p, "/sale?utm_source=news&ad_id=ad2&ttclid=T2");
    expect(a.context.campaign).toEqual({ source: "meta", medium: "cpc", ad_id: "ad1", adset_id: "set1" });
    expect(b.context.campaign).toEqual({ source: "news", ad_id: "ad2" }); // no medium, no adset: nothing is filled from the older touch
    expect(b.identity.session_id).toBe(a.identity.session_id);
    expect(b.context.touch).toMatchObject({ landing_path: "/sale" });
    expect(b.context.touch!.id).not.toBe(a.context.touch!.id);
    expect(p.touches.map((t) => t.campaign.ad_id)).toEqual(["ad2", "ad1"]);
    expect(p.touches[1]!.click_ids).toEqual({ gclid: "G1" });
    expect(p.touches[0]!.click_ids).toEqual({ ttclid: "T2" });
    expect(b.context.click_ids).toMatchObject({ gclid: "G1", ttclid: "T2" }); // session-wide, for ad-platform matching
    for (const e of [a, b]) expect(() => Event.parse(e)).not.toThrow();
  });

  it("the same URL again, a page without parameters, or another parameter is no new touch", () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = make({ consent });
    const a = visit(p, "/landing?utm_source=meta&ad_id=ad1&gclid=G1");
    expect(visit(p, "/landing?utm_source=meta&ad_id=ad1&gclid=G1").context.touch!.id).toBe(a.context.touch!.id);
    expect(visit(p, "/landing?utm_source=meta&ad_id=ad1&gclid=G1&page=2").context.touch!.id).toBe(a.context.touch!.id);
    const plain = visit(p, "/products/hat");
    expect(plain.context.touch!.id).toBe(a.context.touch!.id); // the session's attribution carries on
    expect(plain.context.campaign).toEqual(a.context.campaign);
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    // The first touch lost its ids when marketing was withdrawn. The same URL with ids, on a later page, is a different touch (a strict match: {} is not {gclid}).
    const again = visit(p, "/landing?utm_source=meta&ad_id=ad1&gclid=G1");
    expect(again.context.touch!.id).not.toBe(a.context.touch!.id);
    expect(p.touches).toHaveLength(2);
    const reload = make(); // the same page, loaded again: it reads the stored session
    expect(visit(reload, "/landing?utm_source=meta&ad_id=ad1&gclid=G1").context.touch!.id).toBe(again.context.touch!.id);
    expect(reload.touches).toHaveLength(2);
  });

  it("a reload on the same URL without marketing is no new touch either, and a changed URL is", () => {
    const p = make({ consent: staticConsent({ analytics: true }) });
    const a = visit(p, "/landing?ad_id=ad1&gclid=G1");
    expect(a.context.click_ids).toBeUndefined();
    const reload = make({ consent: staticConsent({ analytics: true }) });
    expect(visit(reload, "/landing?ad_id=ad1&gclid=G1").context.touch!.id).toBe(a.context.touch!.id);
    expect(visit(reload, "/landing?ad_id=ad2").context.touch!.id).not.toBe(a.context.touch!.id);
    expect(reload.touches).toHaveLength(2);
  });

  it("a new session starts a touch, with its landing path and an external referrer only", () => {
    const p = make();
    setReferrer("https://www.example-search.test/results?q=hat");
    const a = visit(p, "/products/hat");
    expect(a.context.touch).toMatchObject({ landing_path: "/products/hat", referrer_origin: "https://www.example-search.test" });
    expect(a.context.campaign).toBeUndefined();
    clock += 31 * 60_000;
    setReferrer(`${location.origin}/collections/all`); // a page of the shop itself
    const b = visit(p, "/cart");
    expect(b.identity.session_id).not.toBe(a.identity.session_id);
    expect(b.context.touch!.id).not.toBe(a.context.touch!.id);
    expect(b.context.touch!.referrer_origin).toBeNull();
    expect(b.context.referrer_origin).toBe(location.origin); // the event's own referrer field is unchanged
  });

  it("drops an unfilled ad macro and takes the next valid ad id", () => {
    const p = make();
    const e = visit(p, "/?fbadid=%7B%7Bad.id%7D%7D&tw_adid=tw_7&utm_source=x&placement=%7B%7Bplacement%7D%7D");
    expect(e.context.campaign).toEqual({ source: "x", ad_id: "tw_7" });
  });

  it("keeps the newest 10 touches", () => {
    const p = make();
    for (let i = 0; i < 11; i++) visit(p, `/?ad_id=ad${i}`);
    expect(p.touches).toHaveLength(10);
    expect(p.touches.map((t) => t.campaign.ad_id)).toEqual(Array.from({ length: 10 }, (_, i) => `ad${10 - i}`));
    expect(stored().touches).toHaveLength(10);
    const reload = make();
    expect(reload.touches).toHaveLength(10);
  });
});

describe("touch history in storage", () => {
  const id = (t: () => number) => createIdentity({ doc: document, now: t, sessionMs: 30 * 60_000, newId: uuid });
  const landing = (identity: ReturnType<typeof id>, ad: string) => { history.replaceState({}, "", `/?ad_id=${ad}`); identity.capture({ clickIds: {}, campaign: { ad_id: ad } }); };

  it("drops a touch after 28 days", () => {
    let t = 1_700_000_000_000;
    const a = id(() => t);
    a.persist(false);
    landing(a, "ad1");
    t += 27 * DAY;
    const b = id(() => t);
    b.persist(false);
    expect(b.touches.map((x) => x.campaign.ad_id)).toEqual(["ad1"]);
    t += 2 * DAY;
    const c = id(() => t);
    c.persist(false);
    expect(c.touches.map((x) => x.campaign.ad_id)).toEqual([]);
    expect(stored().touches.map((x: { campaign: { ad_id: string } }) => x.campaign.ad_id)).not.toContain("ad1");
  });

  it("reads a session in an old or damaged shape without throwing", () => {
    const oldSession = { id: "old-session", last: clock, seq: 3, clickIds: { gclid: "OLD" }, campaign: { source: "old" } }; // before touches: a session with no `touches`
    const good = { id: "ok", sid: "old-session", at: new Date(clock).toISOString(), landing_path: "/", referrer_origin: null, campaign: "bad", click_ids: [1] };
    for (const record of [
      "{not json", "null", "5", "[]",
      JSON.stringify({ ...oldSession, touches: [null, 5, "x", { id: 1 }, { id: "t", sid: "s", at: "yesterday" }, [], good] }),
      JSON.stringify({ ...oldSession, clickIds: "text", touches: { a: 1 } }),
    ]) {
      localStorage.setItem("archway_session", record);
      const p = make();
      expect(() => visit(p, "/")).not.toThrow();
      expect(() => p.touches).not.toThrow();
      for (const t of p.touches) expect(t.campaign && typeof t.campaign).toBe("object");
    }
    localStorage.setItem("archway_session", JSON.stringify(oldSession));
    const p = make();
    const e = visit(p, "/");
    expect(e.identity.session_id).toBe("old-session"); // the old session carries on
    expect(e.sequence).toBe(4);
    expect(e.context.click_ids).toMatchObject({ gclid: "OLD" });
    expect(e.context.touch).toBeDefined();
  });

  it("withdrawing marketing removes click ids from the history, withdrawing analytics removes the history", () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = make({ consent });
    visit(p, "/?ad_id=ad1&gclid=SECRET1");
    expect(localStorage.getItem("archway_session")).toContain("SECRET1");
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    expect(localStorage.getItem("archway_session")).not.toContain("SECRET1");
    expect(localStorage.getItem("archway_session")).toContain("ad1"); // the ad is analytics data
    expect(p.touches[0]!.click_ids).toEqual({});
    consent.set({ decided: true, categories: { ...ALL_CONSENT, analytics: false, marketing: false }, source: "cmp" });
    expect(localStorage.getItem("archway_session")).toBeNull();
    expect(p.touches).toEqual([]);
    const e = visit(p, "/?ad_id=ad2"); // nothing is queued or stored, and the event carries no touch or ad
    expect(e.context.touch).toBeUndefined();
    expect(e.context.campaign).toBeUndefined();
    expect(p.pending).toBe(0);
    expect(localStorage.getItem("archway_session")).toBeNull();
  });

  it("puts the click ids of the same URL back in the history when marketing is granted again", () => {
    const consent = manualConsent({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    const p = make({ consent });
    visit(p, "/?ad_id=ad1&gclid=SECRET1");
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    expect(localStorage.getItem("archway_session")).not.toContain("SECRET1");
    consent.set({ decided: true, categories: ALL_CONSENT, source: "cmp" });
    expect(stored().touches).toHaveLength(1);
    expect(localStorage.getItem("archway_session")).toContain("SECRET1");
    expect(make().touches[0]!.click_ids).toEqual({ gclid: "SECRET1" });
  });

  it("stores no click ids when marketing is not allowed, and no history before the answer is known", () => {
    const consent = manualConsent();
    const p = make({ consent });
    visit(p, "/?ad_id=ad1&gclid=SECRET1");
    expect(localStorage.getItem("archway_session")).toBeNull();
    expect(p.touches).toHaveLength(1); // in memory
    consent.set({ decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" });
    expect(localStorage.getItem("archway_session")).toContain("ad1");
    expect(localStorage.getItem("archway_session")).not.toContain("SECRET1");
  });
});
