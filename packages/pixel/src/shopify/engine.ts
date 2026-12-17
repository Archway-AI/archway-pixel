// The encoder for today's engine collector (`POST /api/collect`, src/collect/validate.ts in the engine repo): a core batch becomes the body that collector accepts,
// `{ token, sentAt, consent, events: [{ event_id, name, timestamp, clientId, sessionId, context, data }] }`, with Shopify names and data shapes.
// What the engine has no column for travels in `context.archway`. Everything is built from the core event (never from the live window), because the encoder
// runs when the batch is sent, which may be on another page. docs/collector-gaps.md lists what the engine loses or refuses.
import type { ArchwayBatch, ArchwayEvent } from "../spec/types.ts";
import { PROTOCOL_VERSION } from "../spec/names.ts";
import { clean, REGISTRY, SHOPIFY_NAME_OF_CORE } from "./registry.ts";
import type { PixelContext, StandardEventName } from "./types.ts";

/** The 13 names the engine collector accepts. `alert_displayed` and `ui_extension_errored` are standard in Shopify, but the engine refuses them today. */
export const ENGINE_EVENTS: readonly StandardEventName[] = [
  "page_viewed", "product_viewed", "collection_viewed", "search_submitted", "product_added_to_cart", "product_removed_from_cart", "cart_viewed",
  "checkout_started", "checkout_contact_info_submitted", "checkout_address_info_submitted", "checkout_shipping_info_submitted", "payment_info_submitted", "checkout_completed",
];
const MAX_CONTEXT_BYTES = 8 * 1024; // the engine's limits (validate.ts)
const MAX_DATA_BYTES = 32 * 1024;

export type EngineEvent = { event_id: string; name: StandardEventName; timestamp: string; clientId?: string; sessionId?: string; context: PixelContext & { archway: Record<string, unknown> }; data: unknown };
export type EngineBody = { token?: string; sentAt: string; consent: { analytics: true; marketing: boolean; preferences: boolean; sale_of_data: boolean }; events: EngineEvent[] };
export type EngineEncoderOptions = {
  /** Where the client id came from, read when a batch is encoded. Default: not reported. */
  clientIdSource?: () => string | undefined;
  /** The site's origin, to turn a page path into the URL the engine's context holds. Default: the window's. */
  origin?: string;
  window?: Window;
};

const loc = (origin: string, path: string) => {
  try { const u = new URL(path, origin || "http://localhost"); return { hash: "", host: u.host, hostname: u.hostname, href: origin ? u.href : path, origin: origin ? u.origin : "", pathname: u.pathname, port: u.port, protocol: u.protocol, search: "" }; }
  catch { return { hash: "", host: "", hostname: "", href: path, origin: "", pathname: path, port: "", protocol: "", search: "" }; }
};
/** `purchase_<order id>`: the engine's id for a purchase, shared with the server's report of the same order. A gid keeps its numeric tail (the id may not hold a slash). */
export const purchaseId = (orderId: string): string => `purchase_${(/(\d+)$/.exec(orderId)?.[1] ?? orderId.replace(/[^A-Za-z0-9_.:-]/g, "_")).slice(0, 100)}`;

/** The keys of `o` named in `map`, under their new names; undefined when none is set. */
const part = (o: object | undefined, map: Record<string, string>): Record<string, unknown> | undefined => {
  const out: Record<string, unknown> = {};
  for (const k in map) { const v = (o as Record<string, unknown> | undefined)?.[k]; if (v != null) out[map[k]!] = v; }
  return Object.keys(out).length ? out : undefined;
};

export function engineEncoder(options: EngineEncoderOptions = {}): (batch: ArchwayBatch) => EngineBody | null {
  const win = options.window ?? (typeof window === "undefined" ? undefined : window);
  const accepted = new Set<string>(ENGINE_EVENTS);
  const enc = new TextEncoder();
  const fits = (v: unknown, max: number) => { const s = JSON.stringify(v); return s.length * 3 <= max || enc.encode(s).length <= max; };

  const wire = (e: ArchwayEvent, source: string | undefined): EngineEvent | null => {
    if (e.type !== "page" && e.type !== "track") return null; // consent, identify, alias and group are not Shopify events
    const name = SHOPIFY_NAME_OF_CORE[e.type === "page" ? "page_view" : e.event_name];
    if (!name || !accepted.has(name)) return null;
    const data = REGISTRY[name].fromCore(e.properties, {});
    if (!data || !fits(data, MAX_DATA_BYTES)) return null;
    const orderId = name === "checkout_completed" ? (e.properties.order_id as string | undefined) : undefined;
    const c = e.context;
    const location = loc(options.origin ?? win?.location.origin ?? "", c.page_path);
    const campaign = part(c.campaign, { source: "source", medium: "medium", name: "campaign", term: "term", content: "content" }); // the engine drops any key named `name`
    const ad = part(c.campaign, { utm_id: "utm_id", ad_id: "ad_id", adset_id: "adset_id", campaign_id: "campaign_id", placement: "placement" });
    const archway: Record<string, unknown> = {
      ...clean({ v: 1, protocol: PROTOCOL_VERSION, core_event_id: e.event_id, sequence: e.sequence, consent: { ...e.consent }, click_ids: c.click_ids && { ...c.click_ids }, campaign, touch: c.touch && { ...c.touch }, ad, client_id_source: source, is_first_order: e.properties.is_first_order }),
      user_id: e.identity.user_id,
    };
    const context: EngineEvent["context"] = {
      document: { characterSet: "UTF-8", location, referrer: c.referrer_origin ?? "", title: c.page_title ?? "" },
      navigator: { cookieEnabled: true, language: c.locale, languages: [c.locale], userAgent: c.user_agent },
      window: {
        innerHeight: win?.innerHeight ?? 0, innerWidth: win?.innerWidth ?? 0, location: { ...location }, origin: location.origin, outerHeight: win?.outerHeight ?? 0, outerWidth: win?.outerWidth ?? 0,
        pageXOffset: 0, pageYOffset: 0, screen: { height: win?.screen?.height ?? 0, width: win?.screen?.width ?? 0 }, screenX: 0, screenY: 0, scrollX: 0, scrollY: 0,
      },
      archway,
    };
    // A context over the engine's 8 KB cap would reject the event: shed the least useful parts first. The consent block goes last: the touch and the ad fields never travel without it.
    for (const drop of ["", "click_ids", "campaign", "touch", "ad", "consent"]) {
      if (drop) delete archway[drop];
      if (fits(context, MAX_CONTEXT_BYTES)) {
        return {
          event_id: orderId ? purchaseId(orderId) : e.event_id, name, timestamp: e.occurred_at, clientId: e.identity.instance_id ?? undefined, sessionId: e.identity.session_id ?? undefined,
          context, data,
        };
      }
    }
    return null;
  };

  return (batch) => {
    if (batch.consent.analytics_storage !== "granted") return null; // the engine refuses a batch without `analytics: true`; so does the pixel
    const source = options.clientIdSource?.();
    const events = batch.events.flatMap((e) => { try { const w = wire(e, source); return w ? [w] : []; } catch { return []; } }); // an event the translation cannot take is dropped alone
    if (!events.length) return null;
    const k = batch.consent;
    return { token: batch.token, sentAt: batch.sent_at, consent: { analytics: true, marketing: k.ad_storage === "granted", preferences: k.functionality_storage === "granted", sale_of_data: k.sale_of_data === "granted" }, events };
  };
}
