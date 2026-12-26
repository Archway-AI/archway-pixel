// Ad click ids. They arrive as URL parameters on the landing page; a platform's server API matches them to an ad click later.
// A URL with click ids starts a touch (identity.ts); the ids are also kept session-wide, and a newer value for a key replaces the older one. Only Meta's two ids are cookies: `_fbc` is built from `fbclid`, `_fbp` is made when no Meta pixel has.
import type { EventContext } from "./spec/types.ts";
import { deleteCookie, readCookie, writeCookie } from "./cookies.ts";

/** The `context.campaign` block: UTM fields and ad ids. */
export type Campaign = NonNullable<EventContext["campaign"]>;

/** URL parameter -> the key it is stored under. */
const PARAMS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "epik", "ScCid", "sclid", "msclkid", "twclid", "rdt_cid", "_kx", "kx", "aleid", "alart"] as const;
const storedKey = (key: string) => (key === "_kx" ? "kx" : key) as ClickIdKey;
const clickIdMap = () => Object.fromEntries(PARAMS.map(k => [k, storedKey(k.toLowerCase())]));
export const CLICK_ID_PARAMS = /* @__PURE__ */ clickIdMap() as {
  readonly [K in typeof PARAMS[number]]: K extends "_kx" ? "kx" : Lowercase<K>
};
export type ClickIdKey = (typeof CLICK_ID_PARAMS)[keyof typeof CLICK_ID_PARAMS];
/** The stored click ids, plus cookie-backed ids aligned with the 19-key Archway Event Spec v1 union. */
export type ClickIds = Partial<Record<ClickIdKey | "fbc" | "fbp" | "ga" | "gcl_aw" | "ttp", string>>;

type Fields = Record<string, unknown>;

/** The click ids named in a URL's query string. The newest value of a repeated key wins. */
export function parseClickIds(search: string): Partial<Record<ClickIdKey, string>> {
  return clickIdsOf(new URLSearchParams(search));
}

function readFields(input: Fields | URLSearchParams, campaign: boolean) {
  const fields: Record<string, string> = {};
  for (const [name, v] of input instanceof URLSearchParams ? input : Object.entries(input)) {
    const k = name.toLowerCase();
    if (typeof v !== "string") continue;
    if (campaign) {
      if (fields[k]) continue;
      // URLSearchParams already decoded the value. A second encoding can hide a click ID or email.
      if (AD_PARAMS.includes(k) ? !AD_ID.test(v) : /@|[?&#].*=|%[\da-f]{2}/is.test(v)) continue;
    }
    fields[k] = v;
  }
  return fields;
}

export function clickIdsOf(input: Fields | URLSearchParams): Partial<Record<ClickIdKey, string>> {
  const fields = readFields(input, false);
  const out: Partial<Record<ClickIdKey, string>> = {};
  for (const key of PARAMS) {
    const k = key.toLowerCase();
    const name = storedKey(k);
    const v = fields[k];
    if (v) out[name] = v.slice(0, 512);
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
/** The ad parameters, in the order they are tried. `fbadid` (Meta), `ad_id` and `tw_adid` (Triple Whale) all fill `ad_id`: the first valid one wins. */
const AD_PARAMS = ["utm_id", "fbadid", "ad_id", "tw_adid", "adset_id", "campaign_id", "placement"];

/** Keep the first valid value per alias, then apply the platform order. */
export function parseCampaign(search: string): Campaign {
  // Some redirects append ?fbclid instead of &fbclid. Repair only bare numeric ad IDs.
  const query = search.replace(/(^\??|&)((?:fbadid|ad_id|tw_adid)=\d{15,20})\?fbclid=[^&]*/gi, "$1$2");
  return campaignOf(new URLSearchParams(query));
}

export function campaignOf(input: URLSearchParams | Fields): Campaign {
  const fields = readFields(input, true);
  const url = input instanceof URLSearchParams;
  const out: Record<string, string> = {};
  for (const k of ["source", "medium", "name", "term", "content", ...AD_PARAMS]) {
    const to = k.endsWith("adid") ? "ad_id" : k;
    const v = fields[url && !AD_PARAMS.includes(k) ? "utm_" + (k === "name" ? "campaign" : k) : k];
    if (v && !out[to]) out[to] = v.slice(0, 256).replace(/[\uD800-\uDBFF]$/, "");
  }
  if (out.placement && Object.keys(out).length === 1) delete out.placement;
  return out;
}
