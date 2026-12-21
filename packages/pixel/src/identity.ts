// First-party identity: the client id (`_archway_cid`), the session and its touches. A touch is one whole visit or campaign URL: its campaign and click ids come
// from one URL and are never mixed with another's. Once analytics is allowed, storage holds the one record (session and touches): every operation loads it, changes it
// and saves it at once, so a tab never writes its own memory over what another tab wrote. The server may set the cookie on the shop's own domain (that survives Safari's
// script-cookie limits); the pixel reads it first and only makes one itself when the server did not. Until analytics is allowed, ids live in memory.
import { clearMetaCookies } from "./clickids.ts";
import { parseCampaign, parseClickIds } from "./clickids.ts";
import type { Campaign, ClickIds } from "./clickids.ts";
import type { ArchwayEvent, EventContext } from "./spec/types.ts";
import { deleteCookie, randomId, readCookie, writeCookie } from "./cookies.ts";

export const CID_COOKIE = "_archway_cid";
/** Set by a server that issued `_archway_cid` itself (value "1"). Only this marker makes the cookie the server's: without it the pixel treats `_archway_cid` as its own and removes it when analytics is withdrawn, on any page. */
export const SERVER_CID_MARKER = "_archway_cid_server";
/** The name the engine's checkout script (src/checkout/assets/analytics.js) writes today. Read, never written, so one visitor keeps one id across both. */
export const LEGACY_CID_COOKIE = "archway_cid";
const KEY = "archway_session";
const CID_MAX_AGE = 365 * 86_400;
const TOUCH_MAX = 10;
const TOUCH_MAX_AGE = 28 * 86_400_000;

/** A touch starts with a session, and with each URL that carries a campaign, ad or click parameter that no touch of the session has. `click_ids` are kept only with marketing consent. */
export type Touch = NonNullable<EventContext["touch"]> & { campaign: Campaign; click_ids: ClickIds };
/** `clickIds` is session-wide, for ad-platform matching: a newer value for a key replaces the older one, other keys stay. `touch` is the newest inserted touch of the session. */
export type Session = { id: string; last: number; seq: number; clickIds: ClickIds; touch: Touch | null };
/** Where the client id came from: a cookie that was already there (set by the server, or by an earlier visit), one this pixel wrote, or memory only (nothing stored yet). */
export type ClientIdSource = "cookie" | "created" | "memory";

export type Identity = {
  readonly clientId: string;
  readonly clientIdSource: ClientIdSource;
  readonly session: Session;
  /** The newest touches, newest first (the order they were made in): at most 10, none more than 28 days from now. Click ids are in them only while marketing is allowed. */
  readonly touches: readonly Touch[];
  /** Starts a new session when the session has been quiet for `sessionMs`. Quiet is counted from the stored record's `last`, so a tab that is active keeps the session alive for an idle one. */
  touch(): boolean;
  /** Reads the URL's campaign and click ids. A URL with neither makes a touch only when the session has none. A URL with click ids is an existing touch when any touch of this session has the same campaign and
   *  the same click ids; a URL with a campaign and no click id, when any touch has the same campaign. Nothing changes then, and the newest touch stays the newest. Otherwise it makes a new touch, which holds this URL's campaign whole.
   *  Click ids are read only while marketing is not denied; they also join the session-wide set (a newer value for a key replaces the older one).
   *  `samePage`: the consent changed on a page whose URL did not: the allowed ids go back on the touch this page made, found by its id, whatever their values. */
  capture(attribution: { clickIds: ClickIds; campaign: Campaign }, samePage?: boolean): void;
  /** Counts the next event in the session, from 1, and marks the session active. */
  nextSequence(): number;
  /** Analytics is allowed. The first call reads the stored session: this page's touches are replayed into it, and the returned function moves an event this page captured before the answer to it (a new event object:
   *  its session, sequence after the stored ones, and kept touch). Later calls only apply a change of `marketing`. Click ids are kept only while it is true; allowing it after a denial first removes what is stored. */
  persist(marketing: boolean): (event: ArchwayEvent) => ArchwayEvent;
  /** The answer is unknown again: stop writing at once. The stored record is left as it is, and the page carries on in a new session in memory until the answer is known. */
  suspend(): void;
  /** The visitor withdrew analytics: stop writing, remove the stored record, `_archway_cid` (unless the server marked it as its own) and `_fbc`/`_fbp`, whichever page wrote them. Touches and click ids leave memory too. */
  forget(): void;
};

type Stored = Touch & { sid: string };
type Rec = { id: string; last: number; seq: number; clickIds: ClickIds; touches: Stored[] };

const storage = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});
const okId = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9][\w.:-]{0,127}$/.test(v);
const has = (o: object) => Object.keys(o).length > 0;
const eq = (a: object, b: object) => JSON.stringify(a) === JSON.stringify(b);
const query = (v: unknown, rename = (k: string) => k) => new URLSearchParams(Object.entries(obj(v)).flatMap(([k, x]) => (typeof x === "string" ? [[rename(k), x]] : []))).toString();
/** Stored click ids and campaign are read back through the URL parsers, so what comes out is as clean as what a landing URL gives. */
const readIds = (v: unknown): ClickIds => parseClickIds(query(v));
const readCampaign = (v: unknown): Campaign => parseCampaign(query(v, (k) => (/^(source|medium|name|term|content)$/.test(k) ? `utm_${k === "name" ? "campaign" : k}` : k)));
/** A stored touch is read field by field, and a touch the event schema would refuse is dropped. */
const readTouch = (v: unknown): Stored[] => {
  const t = obj(v);
  return okId(t.id) && okId(t.sid) && typeof t.landing_path === "string" && typeof t.at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(t.at) && Number.isFinite(Date.parse(t.at))
    ? [{ id: t.id, sid: t.sid, at: t.at, landing_path: safePath(t.landing_path), referrer_origin: typeof t.referrer_origin === "string" ? t.referrer_origin : null, campaign: readCampaign(t.campaign), click_ids: readIds(t.click_ids) }] : [];
};
/** Every path that leaves the pixel goes through this (a landing path, an event's page path). One that can hold a secret (a password reset, an order or checkout token, a cart key) is kept only up to its account, orders, checkouts or cart segment. That segment may follow a locale (`/zh-Hant-TW`, `/en-us`) and a shop number, in
 *  any form a locale takes; a path that only contains one of these words after `/products`, `/collections`, `/pages` or `/blogs` is not cut. */
const PREFIX = /^(?:[a-z]{2,3}(?:-[a-z0-9]{2,8}){0,2}|\d+)$/i;
export const safePath = (path: string): string => {
  const parts = path.split("/");
  for (let i = 1; i < parts.length && i <= 3; i++) {
    if (/^(?:account|orders|checkouts|cart)$/i.test(parts[i]!)) return parts.slice(0, i + 1).join("/");
    if (!PREFIX.test(parts[i]!)) break;
  }
  return path;
};
/** The touch as an event carries it: the touch's own fields, and its campaign when it has one. */
export const eventTouch = (t: Touch | null): Pick<EventContext, "campaign" | "touch"> => (t ? { campaign: has(t.campaign) ? t.campaign : undefined, touch: { id: t.id, at: t.at, landing_path: t.landing_path, referrer_origin: t.referrer_origin } } : {});

export function createIdentity(o: { doc: Document; now: () => number; sessionMs: number; cookieDomain?: string; newId?: () => string }): Identity {
  const newId = o.newId ?? randomId;
  const serverId = readCookie(o.doc, CID_COOKIE) ?? readCookie(o.doc, LEGACY_CID_COOKIE);
  let clientId = serverId ?? newId();
  let source: ClientIdSource = serverId ? "cookie" : "memory";
  const fresh = (touches: Stored[] = []): Rec => ({ id: newId(), last: o.now(), seq: 0, clickIds: {}, touches });
  let rec = fresh();
  let persisted = false;
  let keepClickIds = false;
  let wrote = false; // the storage took a write: a record that is gone then was removed by someone else
  let lastText: string | null | undefined; // what this tab last read or wrote (null: nothing stored), so an unchanged record is not parsed again
  let madeId = ""; // the touch this page load made last
  let referrerRead = false;

  const site = (host: string) => { const d = o.cookieDomain?.replace(/^\./, ""); return d && (host === d || host.endsWith(`.${d}`)) ? d : host; };
  /** The referrer's origin, for the first touch of this page load only (a later touch would repeat the page before the load). Null when there is none or it is on the same site. */
  const referrer = () => { if (referrerRead) return null; referrerRead = true; try { const r = new URL(o.doc.referrer); return site(r.hostname) === site(o.doc.location.hostname) ? null : r.origin; } catch { return null; } };
  const bare = (t: Stored): Stored => ({ ...t, click_ids: {} });
  const strip = (r: Rec): Rec => ({ ...r, clickIds: {}, touches: r.touches.map(bare) });
  const kept = (r: Rec): Rec => ({ ...r, touches: r.touches.filter((t) => Math.abs(o.now() - Date.parse(t.at)) < TOUCH_MAX_AGE).slice(-TOUCH_MAX) });
  const parse = (text: string | null): Rec | null => {
    let v: Record<string, unknown>;
    try { v = obj(JSON.parse(text ?? "null")); } catch { return null; }
    return okId(v.id) && typeof v.last === "number" && Number.isFinite(v.last)
      ? kept({ id: v.id, last: v.last, seq: Number.isSafeInteger(v.seq) && (v.seq as number) >= 0 ? v.seq as number : 0, clickIds: readIds(v.clickIds), touches: Array.isArray(v.touches) ? v.touches.flatMap(readTouch) : [] }) : null; // an old session has no touches
  };
  const read = (): string | null | undefined => { try { const s = storage(); return s ? s.getItem(KEY) : undefined; } catch { return undefined; } }; // undefined: storage does not work
  const current = () => rec.touches.filter((t) => t.sid === rec.id).pop() ?? null;
  /** The one matching rule. A touch without parameters is the session's current touch, if it has one. A touch with a click id is an existing touch when any touch of the session has the same campaign and the same
   *  click ids. A touch with parameters but no click id (the URL was cleaned, or marketing is not allowed) is one when any touch has the same campaign, whatever click ids that touch has. An existing touch
   *  is returned and nothing changes; otherwise the touch is inserted, last, and returned. */
  const place = (t: Stored): Stored => {
    const mine = rec.touches.filter((x) => x.sid === rec.id);
    const hit = has(t.campaign) || has(t.click_ids) ? mine.find((x) => eq(x.campaign, t.campaign) && (!has(t.click_ids) || eq(x.click_ids, t.click_ids))) : mine.pop();
    if (!hit) rec = { ...rec, touches: [...rec.touches, { ...t, sid: rec.id }] };
    return hit ?? t;
  };
  const holdsIds = (r: Rec) => has(r.clickIds) || r.touches.some((t) => has(t.click_ids));
  const save = () => { if (persisted) try { const text = JSON.stringify(rec = kept(rec)); storage()!.setItem(KEY, text); lastText = text; wrote = true; } catch { // storage full or blocked: the record stays in memory. A record that may still hold click ids that were withdrawn is removed, so they never survive.
    if (!keepClickIds) try { const now = read(); if (typeof now === "string" && (parse(now) === null || holdsIds(parse(now)!))) { storage()?.removeItem(KEY); lastText = null; } } catch { /* nothing more can be done */ }
  } };
  /** Reads the record in storage as the truth. Gone after a write of ours (another tab withdrew, or the visitor cleared it): a fresh session with no touches, never the old ones written back. */
  const load = () => {
    const text = persisted ? read() : undefined;
    if (text === undefined || text === lastText) return;
    const r = parse(text);
    if (r || wrote) { rec = r ? (keepClickIds ? r : strip(r)) : fresh(); lastText = text; }
  };

  return {
    get clientId() { return clientId; },
    get clientIdSource() { return source; },
    get session() { load(); return { id: rec.id, last: rec.last, seq: rec.seq, clickIds: rec.clickIds, touch: current() }; },
    get touches() { load(); return rec.touches.map(({ sid: _, ...t }) => (keepClickIds ? t : { ...t, click_ids: {} })).reverse(); },
    touch() {
      load();
      const next = Math.abs(o.now() - rec.last) >= o.sessionMs;
      if (next) { rec = fresh(rec.touches); save(); }
      return next;
    },
    capture(a, samePage) {
      load();
      const ids = persisted && !keepClickIds ? {} : a.clickIds; // a denied answer captures nothing
      if (samePage && rec.touches.some((t) => t.sid === rec.id && t.id === madeId)) {
        // Only the current touch updates the session-wide set: an older tab saving consent again must not put its ids back over a newer touch's.
        rec = { ...rec, clickIds: current()!.id === madeId ? { ...rec.clickIds, ...ids } : rec.clickIds, touches: rec.touches.map((t) => (t.id === madeId ? { ...t, click_ids: { ...t.click_ids, ...ids } } : t)) };
      } else {
        const t = { id: newId(), sid: rec.id, at: new Date(o.now()).toISOString(), landing_path: safePath(o.doc.location.pathname), referrer_origin: referrer(), campaign: a.campaign, click_ids: ids };
        madeId = ""; // a different URL: the touch an earlier URL made is no longer this page's
        if (place(t) !== t) return; // an existing touch: nothing changes
        madeId = t.id;
        rec = { ...rec, clickIds: { ...rec.clickIds, ...ids } };
      }
      save();
    },
    nextSequence() { load(); rec = { ...rec, seq: rec.seq + 1, last: o.now() }; save(); return rec.seq; },
    suspend() {
      if (!persisted) return;
      persisted = false; keepClickIds = false; wrote = false; lastText = undefined; madeId = "";
      rec = fresh();
    },
    forget() {
      persisted = false; keepClickIds = false; wrote = false; lastText = undefined;
      rec = { ...rec, clickIds: {}, touches: [] };
      try { storage()?.removeItem(KEY); } catch { /* blocked storage has nothing to remove */ }
      if (readCookie(o.doc, SERVER_CID_MARKER) !== "1") { deleteCookie(o.doc, CID_COOKIE, o.cookieDomain); source = "memory"; }
      clearMetaCookies(o.doc, o.cookieDomain);
    },
    persist(marketing) {
      let move = (e: ArchwayEvent) => e;
      if (persisted) { load(); keepClickIds = marketing; } // what was stored under a denial is stripped on load, before the flag changes
      else {
        const mem = rec, text = read(), stored = parse(text ?? null);
        persisted = true; keepClickIds = marketing; lastText = text; // a save that fails leaves the record as read: what the page holds is not read over
        if (stored && Math.abs(o.now() - stored.last) < o.sessionMs) {
          // The page's touches go through the same rule as a live URL.
          rec = keepClickIds ? stored : strip(stored);
          const to = new Map<string, Stored>();
          let add: ClickIds = {}; // click ids join the session set only from the touches the replay inserts
          for (const m of mem.touches.filter((t) => t.sid === mem.id)) { const c = keepClickIds ? m : bare(m), h = place(c); to.set(m.id, h); if (h === c) add = { ...add, ...c.click_ids }; } // the current memory session only
          rec = { ...rec, seq: rec.seq + mem.seq, last: o.now(), clickIds: { ...rec.clickIds, ...add } };
          move = (e) => {
            const k = e.context.touch && to.get(e.context.touch.id);
            return e.identity.session_id !== mem.id ? e : { ...e, identity: { ...e.identity, session_id: rec.id }, sequence: stored.seq + e.sequence, context: { ...e.context, ...(k ? eventTouch(k) : {}) } };
          };
        } else { rec = { ...mem, touches: [...(stored?.touches ?? []), ...mem.touches] }; }
      }
      if (!keepClickIds) { rec = strip(rec); clearMetaCookies(o.doc, o.cookieDomain); }
      const existing = readCookie(o.doc, CID_COOKIE) ?? readCookie(o.doc, LEGACY_CID_COOKIE);
      if (existing) { clientId = existing; source = "cookie"; }
      else { writeCookie(o.doc, CID_COOKIE, clientId, { maxAge: CID_MAX_AGE, domain: o.cookieDomain }); source = "created"; }
      save();
      return (e) => { const m = move(e); return m.identity.instance_id === clientId ? m : { ...m, identity: { ...m.identity, instance_id: clientId } }; }; // one session holds one client id
    },
  };
}
