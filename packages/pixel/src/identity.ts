// First-party identity: the client id (`_archway_cid`) and the session. The server may set the cookie on the shop's own domain (that survives Safari's
// script-cookie limits); the pixel reads it first and only makes one itself when the server did not. Until analytics is allowed, ids live in memory.
import { clearMetaCookies } from "./clickids.ts";
import type { ClickIds } from "./clickids.ts";
import { deleteCookie, randomId, readCookie, writeCookie } from "./cookies.ts";

export const CID_COOKIE = "_archway_cid";
/** Set by a server that issued `_archway_cid` itself (value "1"). Only this marker makes the cookie the server's: without it the pixel treats `_archway_cid` as its own and removes it when analytics is withdrawn, on any page. */
export const SERVER_CID_MARKER = "_archway_cid_server";
/** The name the engine's checkout script (src/checkout/assets/analytics.js) writes today. Read, never written, so one visitor keeps one id across both. */
export const LEGACY_CID_COOKIE = "archway_cid";
const SESSION_KEY = "archway_session";
const CID_MAX_AGE = 365 * 86_400;

export type Campaign = { source?: string; medium?: string; name?: string; term?: string; content?: string };
export type Session = { id: string; last: number; seq: number; clickIds: ClickIds; campaign: Campaign };
/** Where the client id came from: a cookie that was already there (set by the server, or by an earlier visit), one this pixel wrote, or memory only (nothing stored yet). */
export type ClientIdSource = "cookie" | "created" | "memory";

export type Identity = {
  readonly clientId: string;
  readonly clientIdSource: ClientIdSource;
  readonly session: Session;
  /** Marks activity: a new session starts after `sessionMs` of quiet. Returns true when one did. */
  touch(defer?: boolean): boolean;
  /** Merges click ids and campaign (UTM) fields into the session. The first value of each wins: they are captured once, at landing. */
  capture(attribution: { clickIds?: ClickIds; campaign?: Campaign }, defer?: boolean): void;
  /** The next event's sequence number in this session, from 1. */
  nextSequence(): number;
  /** Writes the cookie and the session to storage. Call it only when analytics is allowed; later changes are then kept up to date.
   *  Click ids are stored with the session only when `marketing` is true. */
  persist(marketing: boolean): void;
  /** The visitor withdrew analytics: stop writing, remove the stored session, `_archway_cid` (unless the server marked it as its own) and `_fbc`/`_fbp`, whichever page wrote them. Click ids leave memory too. */
  forget(): void;
  /** The visitor withdrew marketing: click ids leave the session, in memory and in storage. */
  dropClickIds(): void;
};

const storage = (): Storage | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

export function createIdentity(o: { doc: Document; now: () => number; sessionMs: number; cookieDomain?: string; newId?: () => string }): Identity {
  const newId = o.newId ?? randomId;
  const serverId = readCookie(o.doc, CID_COOKIE) ?? readCookie(o.doc, LEGACY_CID_COOKIE);
  let clientId = serverId ?? newId();
  let source: ClientIdSource = serverId ? "cookie" : "memory";
  let session: Session = { id: newId(), last: o.now(), seq: 0, clickIds: {}, campaign: {} };
  let persisted = false;
  let keepClickIds = false;

  const save = () => { if (persisted) try { storage()?.setItem(SESSION_KEY, JSON.stringify(keepClickIds ? session : { ...session, clickIds: {} })); } catch { /* storage full or blocked: the session stays in memory */ } };
  const restore = () => {
    try {
      const s = JSON.parse(storage()?.getItem(SESSION_KEY) ?? "null") as Session | null;
      if (s && typeof s.id === "string" && o.now() - s.last < o.sessionMs) session = { id: s.id, last: session.last, seq: Math.max(s.seq ?? 0, session.seq), clickIds: { ...s.clickIds, ...session.clickIds }, campaign: { ...s.campaign, ...session.campaign } };
    } catch { /* a stored session that does not parse is replaced */ }
  };

  return {
    get clientId() { return clientId; },
    get clientIdSource() { return source; },
    get session() { return session; },
    touch(defer) {
      const t = o.now();
      const fresh = t - session.last >= o.sessionMs;
      session = fresh ? { id: newId(), last: t, seq: 0, clickIds: {}, campaign: {} } : { ...session, last: t };
      if (!defer) save();
      return fresh;
    },
    capture(a, defer) {
      session = { ...session, clickIds: { ...a.clickIds, ...session.clickIds }, campaign: { ...a.campaign, ...session.campaign } };
      if (!defer) save();
    },
    nextSequence() { session.seq += 1; save(); return session.seq; },
    forget() {
      persisted = false; keepClickIds = false;
      session = { ...session, clickIds: {} };
      try { storage()?.removeItem(SESSION_KEY); } catch { /* blocked storage has nothing to remove */ }
      if (readCookie(o.doc, SERVER_CID_MARKER) !== "1") { deleteCookie(o.doc, CID_COOKIE, o.cookieDomain); source = "memory"; }
      clearMetaCookies(o.doc, o.cookieDomain);
    },
    dropClickIds() {
      keepClickIds = false;
      session = { ...session, clickIds: {} };
      clearMetaCookies(o.doc, o.cookieDomain);
      save();
    },
    persist(marketing) {
      if (!persisted) { persisted = true; restore(); }
      keepClickIds = marketing;
      const existing = readCookie(o.doc, CID_COOKIE) ?? readCookie(o.doc, LEGACY_CID_COOKIE);
      if (existing) { clientId = existing; source = "cookie"; }
      else { writeCookie(o.doc, CID_COOKIE, clientId, { maxAge: CID_MAX_AGE, domain: o.cookieDomain }); source = "created"; }
      save();
    },
  };
}
