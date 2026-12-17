// Ad click ids. They arrive as URL parameters on the landing page; a platform's server API matches them to an ad click later.
// A URL with click ids starts a touch (identity.ts); the ids are also kept session-wide, and a newer value for a key replaces the older one. Only Meta's two ids are cookies: `_fbc` is built from `fbclid`, `_fbp` is made when no Meta pixel has.
import type { EventContext } from "./spec/types.ts";
import { deleteCookie, readCookie, writeCookie } from "./cookies.ts";

/** The `context.campaign` block: UTM fields and ad ids. */
export type Campaign = NonNullable<EventContext["campaign"]>;

/** URL parameter -> the key it is stored under. */
export const CLICK_ID_PARAMS = {
  gclid: "gclid", gbraid: "gbraid", wbraid: "wbraid", // Google Ads
  fbclid: "fbclid", // Meta
  ttclid: "ttclid", // TikTok
  epik: "epik", // Pinterest
  ScCid: "sccid", sclid: "sclid", // Snapchat
  msclkid: "msclkid", // Microsoft Ads
  twclid: "twclid", // X
  rdt_cid: "rdt_cid", // Reddit
  _kx: "kx", kx: "kx", // Klaviyo
  aleid: "aleid", alart: "alart", // AppLovin (Axon). `aleid` is its click id; `alart` is a second tracking parameter whose meaning AppLovin does not document (docs/compat.md section 7).
} as const;
export type ClickIdKey = (typeof CLICK_ID_PARAMS)[keyof typeof CLICK_ID_PARAMS];
/** The stored click ids, plus cookie-backed ids aligned with the 19-key Archway Event Spec v1 union. */
export type ClickIds = Partial<Record<ClickIdKey | "fbc" | "fbp" | "ga" | "gcl_aw" | "ttp", string>>;

/** The click ids named in a URL's query string. */
export function parseClickIds(search: string): Partial<Record<ClickIdKey, string>> {
  const out: Partial<Record<ClickIdKey, string>> = {};
  if (search) {
    const q = new Map<string, string>();
    for (const [k, v] of new URLSearchParams(search)) q.set(k.toLowerCase(), v); // Snapchat documents `ScCid`; match any case
    for (const p of Object.keys(CLICK_ID_PARAMS)) {
      const v = q.get(p.toLowerCase());
      if (v) out[CLICK_ID_PARAMS[p as keyof typeof CLICK_ID_PARAMS]] = v.slice(0, 512);
    }
  }
  return out;
}

const FB_MAX_AGE = 90 * 86_400;

/** Meta's `_fbc`: `fb.<subdomain index>.<click time ms>.<fbclid>`. The index depends on the cookie domain (0, 1 or 2); 1 is right for a value made without one (docs/compat.md section 7). */
export const makeFbc = (fbclid: string, timeMs: number): string => `fb.1.${timeMs}.${fbclid}`;
/** Meta's `_fbp`: `fb.<subdomain index>.<creation time ms>.<random 10 digits>`. */
export const makeFbp = (timeMs: number): string => `fb.1.${timeMs}.${String(Math.floor(Math.random() * 1e10)).padStart(10, "0")}`;

/** Adds Meta's two cookies to the ids (writing them when `persist`), keeping a `_fbc` already stored for the same fbclid. */
export function withMetaCookies(doc: Document, ids: ClickIds, now: number, persist: boolean, domain?: string): ClickIds {
  const out = { ...ids };
  const raw = doc.cookie || "";
  let fbc = readCookie(raw, "_fbc");
  if (ids.fbclid && !(fbc && fbc.endsWith(`.${ids.fbclid}`))) {
    fbc = makeFbc(ids.fbclid, now);
    if (persist) writeCookie(doc, "_fbc", fbc, { maxAge: FB_MAX_AGE, domain });
  }
  if (fbc) out.fbc = fbc;
  let fbp = readCookie(raw, "_fbp");
  if (!fbp) {
    fbp = makeFbp(now);
    if (persist) writeCookie(doc, "_fbp", fbp, { maxAge: FB_MAX_AGE, domain });
  }
  out.fbp = fbp;
  return out;
}

/** Removes `_fbc` and `_fbp`. They are marketing identifiers: they go when marketing or analytics is withdrawn, whichever page wrote them (a Meta pixel on the page writes the same names, and withdrawal covers it too). */
export function clearMetaCookies(doc: Document, domain?: string): void {
  for (const name of ["_fbc", "_fbp"]) if (readCookie(doc, name) !== null) deleteCookie(doc, name, domain);
}

const AD_ID = /^[\w-]{1,64}$/; // an id is letters, digits, `_` and `-`: an unfilled `{{ad.id}}` macro is not one
/** The ad parameters, in the order they are tried. `fbadid` (Meta), `ad_id` and `tw_adid` (X) all fill `ad_id`: the first valid one wins. */
const AD_PARAMS = ["utm_id", "fbadid", "ad_id", "tw_adid", "adset_id", "campaign_id", "placement"];
/** The campaign block of an event's context: UTM fields, and the ad behind the click. A value that is not a valid id is dropped. */
export function parseCampaign(search: string): Campaign {
  const out: Record<string, string> = {};
  if (/utm_|ad|campaign_id|placement|%/.test(search)) { // a cheap test before parsing: most URLs carry none of these
    const q = new URLSearchParams(search);
    for (const k of ["source", "medium", "campaign", "term", "content"] as const) {
      const v = q.get(`utm_${k}`);
      if (v) out[k === "campaign" ? "name" : k] = v.slice(0, 256).replace(/[\uD800-\uDBFF]$/, "");
    }
    for (const k of AD_PARAMS) {
      const v = q.get(k), to = k.endsWith("adid") ? "ad_id" : k;
      if (v && !out[to] && AD_ID.test(v)) out[to] = v;
    }
    if (out.placement && Object.keys(out).length === 1) delete out.placement; // a placement alone is an internal link, not a campaign
  }
  return out;
}
