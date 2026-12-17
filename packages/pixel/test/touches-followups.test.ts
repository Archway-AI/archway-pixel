import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, ConsentSnapshot, Pixel } from "../src/index.ts";
import { parseCampaign } from "../src/clickids.ts";

const MIN = 60_000;
const T0 = 1_700_000_000_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = T0;
let sent: ArchwayEvent[] = [];
const yes = { decided: true, categories: ALL_CONSENT, source: "cmp" } as const;
const noAnalytics = { decided: true, categories: { ...ALL_CONSENT, analytics: false }, source: "cmp" } as const; // marketing stays allowed
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const transport = async (_u: string, body: string) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok" as const; };
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport, newId: uuid, now: () => clock, consent: manualConsent(yes), ...over });
  pixels.push(p);
  return p;
};
const at = (p: Pixel, url: string): ArchwayEvent => { history.replaceState({}, "", url); clock += 1000; return p.page(); };
const stored = () => JSON.parse(localStorage.getItem("archway_session") ?? "null");
const record = (touches: object[], extra: object = {}) => localStorage.setItem("archway_session", JSON.stringify({ id: "s-live", last: clock, seq: 0, clickIds: {}, touches, ...extra }));
const stub = (id: string, ad: string) => ({ id, sid: "s-live", at: new Date(clock).toISOString(), landing_path: "/", referrer_origin: null, campaign: { ad_id: ad }, click_ids: {} });
const gclids = () => stored().touches.map((t: { campaign: { ad_id?: string }; click_ids: { gclid?: string } }) => [t.campaign.ad_id, t.click_ids.gclid]);

beforeEach(() => { n = 0; clock = T0; sent = []; document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); localStorage.clear(); history.replaceState({}, "", "/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; vi.restoreAllMocks(); });

describe("the same-page exception", () => {
  it("back on A after B, a first yes puts no click id on B's touch", () => {
    const consent = manualConsent();
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=G1"); at(p, "/?ad_id=B&gclid=G2"); at(p, "/?ad_id=A&gclid=G1"); // a single-page app, then Back
    consent.set(yes);
    at(p, "/?ad_id=A&gclid=G1");
    expect(gclids()).toEqual([["A", "G1"], ["B", "G2"]]);
  });

  it("the same answer saved again does not either", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    at(p, "/?ad_id=A&gclid=G1"); at(p, "/?ad_id=B&gclid=G2"); at(p, "/?ad_id=A&gclid=G1");
    consent.set({ ...yes });
    at(p, "/?ad_id=A&gclid=G1");
    expect(gclids()).toEqual([["A", "G1"], ["B", "G2"]]);
  });

  it("an older tab that saves consent again does not put its click id back session-wide", () => {
    const c1 = manualConsent(yes), c2 = manualConsent(yes);
    const tab1 = make({ consent: c1 }), tab2 = make({ consent: c2 });
    at(tab1, "/?ad_id=A&gclid=G1");
    at(tab2, "/?ad_id=B&gclid=G2");
    expect(stored().clickIds.gclid).toBe("G2");
    c1.set({ ...yes });
    at(tab1, "/?ad_id=A&gclid=G1");
    expect(stored().clickIds.gclid).toBe("G2");
    expect(gclids()).toEqual([["A", "G1"], ["B", "G2"]]);
  });
});

describe("older browsers", () => {
  it("a page view uses no array method newer than ES2022", () => {
    const names = ["findLast", "findLastIndex", "toSorted", "toReversed", "toSpliced", "with"] as const;
    const saved = names.map((k) => [k, (Array.prototype as unknown as Record<string, unknown>)[k]] as const);
    for (const k of names) delete (Array.prototype as unknown as Record<string, unknown>)[k];
    try {
      const p = make();
      expect(() => { at(p, "/?ad_id=A"); at(p, "/?ad_id=B"); void p.touches; }).not.toThrow();
    } finally { for (const [k, v] of saved) if (v) (Array.prototype as unknown as Record<string, unknown>)[k] = v; }
  });
});

describe("a late yes into a live stored session", () => {
  it("a failed save does not lose what the page held: no number twice, one touch id for one landing", async () => {
    record([stub("t-live", "L")], { seq: 3 });
    const consent = manualConsent();
    const p = make({ consent });
    const a = at(p, "/?ad_id=X"); // seq 1 in memory
    const b = at(p, "/?ad_id=X"); // seq 2 in memory
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("full"); });
    consent.set(yes);
    const c = at(p, "/?ad_id=X");
    const d = at(p, "/?ad_id=X");
    await p.flush();
    const seq = sent.filter((e) => e.type === "page").map((e) => e.sequence);
    expect(new Set(seq).size).toBe(seq.length);
    expect([a, b, c, d].map((e) => e.event_id).every((id) => sent.some((e) => e.event_id === id))).toBe(true);
    const touchIds = new Set(sent.filter((e) => e.type === "page").map((e) => e.context.touch!.id));
    expect(touchIds.size).toBe(1);
  });

  it("moved events take the kept client id, with a stored session or without one", async () => {
    for (const live of [true, false]) {
      localStorage.clear(); sent = [];
      document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; });
      if (live) record([stub("t-live", "L")], { seq: 1 });
      const consent = manualConsent();
      const p = make({ consent });
      const e = at(p, "/");
      document.cookie = "_archway_cid=00000000-0000-4000-8000-cccccccccccc; Path=/"; // another tab kept the client id first
      consent.set(yes);
      await p.flush();
      const got = sent.find((x) => x.event_id === e.event_id)!;
      expect(got.identity.instance_id).toBe("00000000-0000-4000-8000-cccccccccccc");
      p.destroy();
    }
  });

  it("an idle roll before the answer replays only the touches of the current memory session", () => {
    const consent = manualConsent();
    const p = make({ consent });
    at(p, "/?ad_id=OLD");
    clock += 31 * MIN;
    at(p, "/?ad_id=NEW");
    record([stub("t-live", "L")]); // another tab kept a live session
    consent.set(yes);
    expect(stored().touches.map((t: { campaign: { ad_id: string } }) => t.campaign.ad_id)).toEqual(["L", "NEW"]);
  });
});

describe("placement alone", () => {
  it("is not a campaign, but travels with a UTM or another ad parameter", () => {
    expect(parseCampaign("?placement=hero")).toEqual({});
    expect(parseCampaign("?placement=hero&utm_source=g")).toEqual({ source: "g", placement: "hero" });
    expect(parseCampaign("?placement=hero&ad_id=a1")).toEqual({ ad_id: "a1", placement: "hero" });
  });

  it("an internal link with only a placement starts no touch", () => {
    const p = make();
    at(p, "/?utm_source=g");
    at(p, "/shop?placement=hero");
    expect(stored().touches).toHaveLength(1);
  });
});

describe("analytics denied", () => {
  it("writes no _fbp or _fbc even when marketing is allowed", () => {
    const p = make({ consent: manualConsent(noAnalytics) });
    at(p, "/?fbclid=ABC");
    expect(document.cookie).not.toContain("_fbp");
    expect(document.cookie).not.toContain("_fbc");
  });
});

describe("consent read again when the page comes back", () => {
  const source = (start: ConsentSnapshot) => { const s = { snap: start, read: () => s.snap, subscribe: () => () => undefined }; return s; };
  const visible = () => Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
  afterEach(() => { delete (document as unknown as { visibilityState?: string }).visibilityState; });

  it("a withdrawal made in another tab is acted on at pageshow and when the tab shows", () => {
    for (const fire of [() => window.dispatchEvent(new Event("pageshow")), () => { visible(); document.dispatchEvent(new Event("visibilitychange")); }]) {
      localStorage.clear();
      const s = source(yes);
      const p = make({ consent: s });
      at(p, "/?ad_id=A");
      expect(localStorage.getItem("archway_session")).not.toBeNull();
      s.snap = { ...yes, categories: { ...ALL_CONSENT, analytics: false, marketing: false } };
      fire();
      expect(localStorage.getItem("archway_session")).toBeNull();
      expect(p.pending).toBe(0);
      p.destroy();
    }
  });

  it("nothing changed: no event, no write", () => {
    const s = source(yes);
    const p = make({ consent: s });
    at(p, "/?ad_id=A");
    const before = p.pending;
    const write = vi.spyOn(Storage.prototype, "setItem");
    window.dispatchEvent(new Event("pageshow"));
    visible(); document.dispatchEvent(new Event("visibilitychange"));
    expect(p.pending).toBe(before);
    expect(write).not.toHaveBeenCalled();
  });

  it("destroy removes the listeners", () => {
    const s = source(yes);
    const p = make({ consent: s });
    at(p, "/?ad_id=A");
    p.destroy();
    s.snap = { ...yes, categories: { ...ALL_CONSENT, analytics: false } };
    window.dispatchEvent(new Event("pageshow"));
    expect(localStorage.getItem("archway_session")).not.toBeNull();
  });
});
