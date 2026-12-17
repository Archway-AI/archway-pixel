import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, Pixel } from "../src/index.ts";
import { Event } from "../src/spec/schema.ts";

// The one stored record is the truth, and every operation loads it, changes it and saves it.
const MIN = 60_000;
const DAY = 86_400_000;
const T0 = 1_700_000_000_000;
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
let pixels: Pixel[] = [];
let clock = T0;
let sent: ArchwayEvent[] = [];
const yes = { decided: true, categories: ALL_CONSENT, source: "cmp" } as const;
const noMarketing = { decided: true, categories: { ...ALL_CONSENT, marketing: false }, source: "cmp" } as const;
const noAnalytics = { decided: true, categories: { ...ALL_CONSENT, analytics: false, marketing: false }, source: "cmp" } as const;
type Transport = (u: string, body: string) => Promise<"ok" | "retry" | "drop">;
const okTransport: Transport = async (_u, body) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok"; };
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => {
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport: okTransport, newId: uuid, now: () => clock, consent: manualConsent(yes), ...over });
  pixels.push(p);
  return p;
};
const at = (p: Pixel, url: string): ArchwayEvent => { history.replaceState({}, "", url); clock += 1000; return p.page(); };
const stored = () => JSON.parse(localStorage.getItem("archway_session") ?? "null");
const ads = (list: readonly { campaign?: { ad_id?: string } }[]) => list.map((t) => t.campaign?.ad_id);
const record = (touches: object[], extra: object = {}) => localStorage.setItem("archway_session", JSON.stringify({ id: "s-live", last: clock, seq: 0, clickIds: {}, touches, ...extra }));
const stub = (id: string, ad: string | undefined, over: object = {}) => ({ id, sid: "s-live", at: new Date(clock).toISOString(), landing_path: "/", referrer_origin: null, campaign: ad ? { ad_id: ad } : {}, click_ids: {}, ...over });

beforeEach(() => { n = 0; clock = T0; sent = []; document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); localStorage.clear(); history.replaceState({}, "", "/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; });

describe("one matching rule", () => {
  it("/home then /lp?gclid=G1 is two touches, each event carrying its own, also with late consent", async () => {
    const p = make();
    const home = at(p, "/home");
    const lp = at(p, "/lp?gclid=G1");
    expect(lp.context.touch!.id).not.toBe(home.context.touch!.id);
    expect(p.touches.map((t) => t.click_ids)).toEqual([{ gclid: "G1" }, {}]);
    localStorage.clear(); sent = [];
    const consent = manualConsent();
    const q = make({ consent });
    const h = at(q, "/home");
    const l = at(q, "/lp?gclid=G1");
    consent.set(yes);
    await q.flush();
    const byId = new Map(sent.map((e) => [e.event_id, e]));
    expect(byId.get(h.event_id)!.context.touch!.id).not.toBe(byId.get(l.event_id)!.context.touch!.id);
    expect(q.touches).toHaveLength(2);
    expect(q.touches[0]!.click_ids).toEqual({ gclid: "G1" });
    expect(q.touches[1]!.click_ids).toEqual({});
  });

  it("?utm_source=google then the same with gclid=G2 is a new touch; the first keeps no click id", () => {
    const p = make();
    const a = at(p, "/?utm_source=google");
    const b = at(p, "/?utm_source=google&gclid=G2");
    expect(b.context.touch!.id).not.toBe(a.context.touch!.id);
    expect(p.touches.map((t) => t.click_ids)).toEqual([{ gclid: "G2" }, {}]);
  });

  it("/a?gclid=G1, marketing off and on, then /b?gclid=G2: G1 goes back on a's touch, and G2 is b's", () => {
    const consent = manualConsent(yes);
    const p = make({ consent });
    at(p, "/a?gclid=G1");
    consent.set(noMarketing);
    expect(p.touches[0]!.click_ids).toEqual({});
    consent.set(yes);
    const again = at(p, "/a?gclid=G1"); // the same page, asked again after the consent change
    expect(p.touches).toHaveLength(1);
    expect(p.touches[0]!.click_ids).toEqual({ gclid: "G1" });
    const b = at(p, "/b?gclid=G2");
    expect(b.context.touch!.id).not.toBe(again.context.touch!.id);
    expect(p.touches.map((t) => t.click_ids)).toEqual([{ gclid: "G2" }, { gclid: "G1" }]);
    expect(b.context.click_ids).toMatchObject({ gclid: "G2" }); // the newer value wins
  });

  it("stored A, then B and A before the answer: A is not repeated, B is added", async () => {
    record([stub("t-a", "A")], { seq: 3 });
    const consent = manualConsent();
    const p = make({ consent });
    const b = at(p, "/?ad_id=B");
    const a = at(p, "/?ad_id=A");
    consent.set(yes);
    await p.flush();
    expect(ads(stored().touches)).toEqual(["A", "B"]);
    const sentA = sent.find((e) => e.event_id === a.event_id)!;
    expect(sentA.context.touch!.id).toBe("t-a");
    expect(sent.find((e) => e.event_id === b.event_id)!.context.campaign).toEqual({ ad_id: "B" });
  });

  it("tab 1 on A, tab 2 opens B, tab 1 reloads A: A is in the history, so nothing is added", () => {
    const tab1 = make();
    at(tab1, "/?ad_id=A");
    const tab2 = make();
    at(tab2, "/?ad_id=B");
    tab1.destroy();
    const reloaded = make();
    const e = at(reloaded, "/?ad_id=A");
    expect(ads(stored().touches)).toEqual(["A", "B"]);
    expect(e.context.campaign).toEqual({ ad_id: "B" }); // the newest inserted touch stays the session's current one
  });

  it("the same ad with no click id, clicked again after another ad, is not a new touch (the accepted limit)", () => {
    const p = make();
    at(p, "/?ad_id=A"); at(p, "/?ad_id=B"); at(p, "/?ad_id=A");
    expect(ads(p.touches)).toEqual(["B", "A"]);
  });
});

describe("two tabs, one record", () => {
  it("tab 1 withdraws marketing while tab 2 holds the grant and captures G2; tab 1 captures, then grants", () => {
    const c1 = manualConsent(yes), c2 = manualConsent(yes);
    const tab1 = make({ consent: c1 }), tab2 = make({ consent: c2 });
    at(tab1, "/a?gclid=G1");
    c1.set(noMarketing);
    expect(localStorage.getItem("archway_session")).not.toContain("G1");
    at(tab2, "/b?gclid=G2");
    expect(localStorage.getItem("archway_session")).toContain("G2");
    at(tab1, "/c?gclid=G3"); // marketing is withdrawn here: no id is read
    expect(localStorage.getItem("archway_session")).not.toContain("G3");
    c1.set(yes);
    expect(localStorage.getItem("archway_session")).not.toContain("G2"); // what the other tab stored under this tab's "no" is removed before the flag changes
    expect(tab1.touches.flatMap((t) => Object.values(t.click_ids)).filter((v) => v.startsWith("G"))).toEqual(["G3"]); // this page's own URL goes back on the touch this page made
  });

  it("the clock going back 10 minutes between two tabs does not end the session", () => {
    let c2 = clock;
    const tab1 = make(), tab2 = make({ now: () => c2 });
    const a = at(tab1, "/");
    c2 = clock - 10 * MIN;
    history.replaceState({}, "", "/x");
    const b = tab2.page();
    expect(b.identity.session_id).toBe(a.identity.session_id);
    expect(b.sequence).toBe(a.sequence + 1);
  });

  it("tab 1 idle for 31 minutes while tab 2 is active keeps the session alive", () => {
    const tab1 = make(), tab2 = make();
    const a = at(tab1, "/");
    for (let i = 0; i < 4; i++) { clock += 8 * MIN; at(tab2, "/p"); }
    expect(at(tab1, "/q").identity.session_id).toBe(a.identity.session_id);
  });

  it("tab 1 withdraws analytics, tab 2 sends events and captures, then a later grant: the old history never comes back", () => {
    const c1 = manualConsent(yes), c2 = manualConsent(yes);
    const tab1 = make({ consent: c1 }), tab2 = make({ consent: c2 });
    const first = at(tab1, "/?ad_id=old&gclid=GOLD");
    c1.set(noAnalytics);
    expect(localStorage.getItem("archway_session")).toBeNull();
    const e = at(tab2, "/?ad_id=new&gclid=GNEW");
    expect(e.identity.session_id).not.toBe(first.identity.session_id);
    expect(e.sequence).toBe(1);
    expect(ads(stored().touches)).toEqual(["new"]);
    c1.set(yes);
    expect(localStorage.getItem("archway_session")).not.toContain("old");
    expect(localStorage.getItem("archway_session")).not.toContain("GOLD");
    expect(ads(tab1.touches)).toEqual(["new"]);
  });

  it("a record cleared by the visitor starts a fresh session with no touches", () => {
    const p = make();
    const a = at(p, "/?ad_id=A&gclid=G1");
    localStorage.clear();
    const b = at(p, "/plain");
    expect(b.identity.session_id).not.toBe(a.identity.session_id);
    expect(ads(p.touches)).toEqual([undefined]);
    expect(localStorage.getItem("archway_session")).not.toContain("G1");
  });
});

describe("order and time", () => {
  it("ten future-dated touches are dropped, and a real one is kept", () => {
    record(Array.from({ length: 10 }, (_, i) => stub(`f${i}`, `future${i}`, { at: new Date(clock + 40 * DAY + i).toISOString() })));
    const p = make();
    at(p, "/?ad_id=real");
    expect(ads(p.touches)).toEqual(["real"]);
  });

  it("a stored time of the form +012025-... is refused", () => {
    record([stub("odd", "odd", { at: "+012025-01-01T00:00:00.000Z" }), stub("ok", "fine")]);
    const p = make();
    const e = at(p, "/");
    expect(ads(p.touches)).toEqual(["fine"]);
    expect(() => Event.parse(e)).not.toThrow();
  });

  it("a stored sequence of 1.5 counts from zero", () => {
    record([stub("t", "A")], { seq: 1.5 });
    const e = at(make(), "/");
    expect(e.sequence).toBe(1);
    expect(() => Event.parse(e)).not.toThrow();
  });
});

describe("events before the answer", () => {
  it("one session, and no number is used twice, before and after consent", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    at(p, "/"); at(p, "/x"); p.track("search_submitted", { query: "q" });
    consent.set(yes);
    at(p, "/y"); p.track("search_submitted", { query: "q" });
    await p.flush();
    const seq = sent.map((e) => e.sequence);
    expect(new Set(seq).size).toBe(seq.length);
    expect(new Set(sent.map((e) => e.identity.session_id)).size).toBe(1);
    expect([...seq].sort((a, b) => a - b)).toEqual(seq.map((_, i) => i + 1));
  });

  it("with a live stored session the page's events come after the stored ones, as new events", async () => {
    record([stub("t-a", "A")], { seq: 3 });
    const consent = manualConsent();
    const p = make({ consent });
    const first = at(p, "/"); // sequence 1 in memory
    consent.set(yes);
    at(p, "/y");
    await p.flush();
    const mine = sent.find((e) => e.event_id === first.event_id)!;
    expect(mine.identity.session_id).toBe("s-live");
    expect(mine.sequence).toBe(4);
    expect(mine).not.toBe(first);
    expect(first.sequence).toBe(1); // the event the page returned is not changed in place
    const seq = sent.map((e) => e.sequence);
    expect(new Set(seq).size).toBe(seq.length);
  });

  it("a listener that freezes every event does not break the late move", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    p.subscribe("all_events", (e) => { Object.freeze(e); Object.freeze(e.context); Object.freeze(e.identity); }, { consentExempt: true });
    record([stub("t-a", "A")], { seq: 2 });
    at(p, "/?ad_id=B");
    consent.set(yes);
    await expect(p.flush()).resolves.toBeUndefined();
    expect(sent.length).toBeGreaterThan(0);
    expect(sent[0]!.identity.session_id).toBe("s-live");
  });

  it("the queue and the held list share the new event: a gated listener hears the moved one", async () => {
    const consent = manualConsent();
    const p = make({ consent });
    const heard: ArchwayEvent[] = [];
    p.subscribe("all_events", (e) => heard.push(e));
    record([stub("t-a", "A")], { seq: 2 });
    at(p, "/?ad_id=A");
    consent.set(yes);
    await p.flush();
    expect(heard[0]!.event_id).toBe(sent[0]!.event_id);
    expect(heard[0]!.identity.session_id).toBe("s-live");
    expect(heard[0]!.sequence).toBe(sent[0]!.sequence);
  });
});

describe("a request in flight", () => {
  const slow = () => {
    const reply: { go: (v: "ok" | "retry") => void } = { go: () => undefined };
    let calls = 0;
    const transport: Transport = (_u, body) => { calls++; sent.push(...(JSON.parse(body) as ArchwayBatch).events); return calls > 1 ? Promise.resolve("ok") : new Promise((resolve) => { reply.go = resolve; }); }; // only the first request waits
    return { reply, transport, calls: () => calls };
  };

  it("analytics withdrawn and granted while a request is out: a retry reply does not requeue", async () => {
    const consent = manualConsent(yes);
    const s = slow();
    const p = make({ consent, transport: s.transport });
    const page = at(p, "/");
    const flushed = p.flush();
    await Promise.resolve();
    consent.set(noAnalytics);
    consent.set(yes);
    s.reply.go("retry");
    await flushed;
    await p.flush();
    expect(p.pending).toBe(0);
    expect(sent.filter((e) => e.event_id === page.event_id)).toHaveLength(1); // sent once, never again
  });

  it("marketing withdrawn and granted while a request is out: the retry comes back without click ids", async () => {
    const consent = manualConsent(yes);
    const s = slow();
    const p = make({ consent, transport: s.transport });
    const page = at(p, "/?ad_id=A&gclid=GFLIGHT");
    const flushed = p.flush();
    await Promise.resolve();
    consent.set(noMarketing);
    consent.set(yes);
    s.reply.go("retry");
    await flushed;
    expect(p.pending).toBeGreaterThan(0);
    sent = [];
    const second = p.flush();
    await Promise.resolve();
    s.reply.go("ok");
    await second;
    const resent = sent.filter((e) => e.event_id === page.event_id);
    expect(resent).toHaveLength(1);
    expect(resent[0]!.context.click_ids).toBeUndefined();
  });

  it("marketing still withdrawn on a retry: the requeued events carry no click ids", async () => {
    const consent = manualConsent(yes);
    const s = slow();
    const p = make({ consent, transport: s.transport });
    const page = at(p, "/?ad_id=A&gclid=GFLIGHT");
    const flushed = p.flush();
    await Promise.resolve();
    consent.set(noMarketing);
    s.reply.go("retry");
    await flushed;
    sent = [];
    const again = p.flush();
    await Promise.resolve();
    s.reply.go("ok");
    await again;
    const resent = sent.filter((e) => e.event_id === page.event_id);
    expect(resent).toHaveLength(1);
    expect(resent[0]!.context.click_ids).toBeUndefined();
  });
});

describe("the 256 cut", () => {
  it("a value cut inside an emoji keeps no half of it, over three loads", () => {
    const value = `${"a".repeat(255)}\u{1F600}`; // the emoji starts at unit 255 and ends at 257
    const seen: string[] = [];
    for (let i = 0; i < 3; i++) {
      const p = make({ consent: staticConsent(true) });
      const e = at(p, `/?utm_source=${encodeURIComponent(value)}`);
      expect(() => Event.parse(e)).not.toThrow();
      const source = e.context.campaign!.source!;
      expect(/[\uD800-\uDBFF]$/.test(source)).toBe(false);
      seen.push(source);
      p.destroy();
    }
    expect(new Set(seen).size).toBe(1);
    expect(seen[0]!.length).toBeLessThanOrEqual(256);
  });
});
