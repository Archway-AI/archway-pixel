// Ad click ids. They arrive as URL parameters on the landing page; a platform's server API matches them to an ad click later.
// Captured once per session and kept with it. Only Meta's two ids are cookies: `_fbc` is built from `fbclid`, `_fbp` is made when no Meta pixel has.
import { deleteCookie, readCookie, writeCookie } from "./cookies.ts";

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

/** UTM parameters, as the campaign block of an event's context. */
export function parseCampaign(search: string): { source?: string; medium?: string; name?: string; term?: string; content?: string } {
  const out: Record<string, string> = {};
  if (/utm_|%/.test(search)) {
    const q = new URLSearchParams(search);
    for (const k of ["source", "medium", "campaign", "term", "content"] as const) {
      const v = q.get(`utm_${k}`);
      if (v) out[k === "campaign" ? "name" : k] = v.slice(0, 256);
    }
  }
  return out;
}
