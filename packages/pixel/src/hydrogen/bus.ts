// `installAnalyticsBus`: a compatible `window.Shopify.analytics` for a storefront that renders no `ShopifyScripts`. Hydrogen's `useCartAnalytics()` and a store's own
// `getAnalytics()?.publish(...)` find `window.Shopify.analytics` and need `publish`, `addDestination` and `getConfig`. This is that, and nothing else: it loads no
// script and makes no request. It behaves as Hydrogen's inline bus does (docs/compat.md section 5a): a replay buffer of the last 500 events for destinations added
// later; the current URL filled in on view events and the shop filled in when absent; events released to destinations only while the visitor allows analytics
// (judged by the pixel's own consent source, not Shopify's script); and the buffer cleared, and recording stopped, when the answer is no.
//
// If a bus already exists (`ShopifyScripts` renders Shopify's own, even with `shopifyAnalytics={false}`), this installs nothing and returns that one.
// Install it before anything that reads the bus: `trackCartAnalytics` throws when it is missing.
import { shopifyConsent } from "../consent.ts";
import type { ConsentSource } from "../consent.ts";
import type { Pixel } from "../pixel.ts";
import { BUS_EVENTS } from "./map.ts";
import type { BusConfig, BusDestination, BusEventName, BusShop, HydrogenBus } from "./types.ts";

export type BusOptions = {
  window?: Window;
  /** Where the visitor's answer comes from. Default: `window.Shopify.customerPrivacy`. Pass the pixel's own source so both agree. */
  consent?: ConsentSource;
  /** The shop the bus reports in `getConfig()` and fills into payloads. A bare shop id is made a Shop GID, as Hydrogen does. */
  shop?: BusShop | null;
  customData?: Record<string, unknown>;
  /** Source of `getTrackingValues()`: this pixel's client and session ids. Without it the values are empty strings. */
  pixel?: Pick<Pixel, "clientId" | "sessionId">;
  /** Events kept for destinations added later. Default 500, as Hydrogen's. */
  bufferSize?: number;
};
export type InstalledBus = { bus: HydrogenBus; /** false when a bus was already there. */ installed: boolean; destroy(): void };

type Record_ = { sequence: number; event: BusEventName; payload: unknown };
type Dest = { name: string; subs: Map<string, Set<(payload: never, ctx: never) => void>>; next: number; catching: boolean; cleanup?: () => void };
const VIEWS = new Set<string>(["page_viewed", "product_viewed", "collection_viewed", "cart_viewed", "search_viewed"]);
const GID = "gid://shopify/Shop/";
const normalize = (shop: BusShop | null | undefined): BusShop | null => (shop ? ({ ...shop, shopId: shop.shopId.startsWith(GID) ? shop.shopId : `${GID}${shop.shopId}` } as BusShop) : null);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function installAnalyticsBus(options: BusOptions = {}): InstalledBus {
  const win = options.window ?? window;
  const holder = ((win as unknown as { Shopify?: Record<string, unknown> }).Shopify ??= {}) as { analytics?: HydrogenBus };
  if (holder.analytics) return { bus: holder.analytics, installed: false, destroy: () => {} };

  const consent = options.consent ?? shopifyConsent(win);
  const limit = options.bufferSize ?? 500;
  const shop = normalize(options.shop);
  const config: BusConfig = { shop, consent: {}, customData: options.customData };
  const buffer: Record_[] = [];
  const active = new Set<Dest>();
  const names = new Set<string>();
  const resume = new Map<string, number>(); // the next event a removed destination has not seen, so adding the same name again repeats nothing
  let sequence = 0;
  let recording = true;
  let destroyed = false;
  const fail = (error: unknown) => queueMicrotask(() => { throw error; });
  const canTrack = () => { const s = consent.read(); return s.decided && s.categories.analytics; };

  const deliver = (d: Dest, r: Record_) => {
    d.next = Math.max(d.next, r.sequence + 1);
    for (const cb of [...(d.subs.get(r.event) ?? [])]) {
      try { (cb as (p: unknown, c: unknown) => void)(r.payload, { getTrackingValues: () => (canTrack() ? { uniqueToken: options.pixel?.clientId ?? "", visitToken: options.pixel?.sessionId ?? "" } : { uniqueToken: "", visitToken: "" }) }); } catch (error) { fail(error); }
    }
  };
  /** Delivers, in order, every kept event the destination has not seen. An event published from inside a callback waits its turn here. */
  const catchUp = (d: Dest) => {
    if (d.catching) return;
    d.catching = true;
    const start = sequence;
    try {
      while (active.has(d) && canTrack()) {
        if (sequence - start > limit) return; // a destination that publishes without end
        const first = buffer[0];
        const next = first && buffer[Math.max(0, d.next - first.sequence)];
        if (!next) return;
        deliver(d, next);
      }
    } finally { d.catching = false; }
  };
  /** The answer arrived. Yes: deliver what was kept. No: forget it and record nothing until a later yes. */
  const replay = (clear = false) => {
    if (!canTrack()) { if (clear) { buffer.length = 0; recording = false; } return; }
    recording = true;
    for (const d of active) catchUp(d);
  };
  const onConsent = () => { if (!destroyed) { const s = consent.read(); replay(s.decided && !s.categories.analytics); } };

  const bus: HydrogenBus = {
    publish(event, payload) {
      if (destroyed || !BUS_EVENTS.includes(event)) return;
      let body: unknown = payload ?? {};
      if (isObject(body)) {
        body = Object.hasOwn(body, "shop") ? { ...body, shop: normalize(body.shop as BusShop | null | undefined) } : { ...body, shop };
        if (VIEWS.has(event) && !(typeof (body as { url?: unknown }).url === "string" && (body as { url: string }).url)) body = { ...(body as object), url: win.location.href };
      }
      const tracking = canTrack();
      if (tracking) recording = true;
      if (recording) { buffer.push({ sequence, event, payload: body }); if (buffer.length > limit) buffer.shift(); }
      sequence++;
      if (tracking) for (const d of active) catchUp(d);
    },
    addDestination(destination: BusDestination) {
      if (names.has(destination.name)) return () => {};
      names.add(destination.name);
      const dest: Dest = { name: destination.name, subs: new Map(), next: resume.get(destination.name) ?? 0, catching: false };
      resume.delete(destination.name);
      let removed = false;
      const subscribe = (event: string, cb: (payload: never, ctx: never) => void) => {
        if (removed || !BUS_EVENTS.includes(event as BusEventName)) return () => {};
        const set = dest.subs.get(event) ?? new Set();
        dest.subs.set(event, set);
        set.add(cb);
        return () => { set.delete(cb); };
      };
      const remove = () => {
        if (removed) return;
        removed = true;
        active.delete(dest);
        names.delete(dest.name);
        resume.set(dest.name, dest.next);
        dest.subs.clear();
        dest.cleanup?.();
      };
      const ready = (cleanup: void | (() => void)) => {
        if (removed) { if (typeof cleanup === "function") cleanup(); return; }
        if (typeof cleanup === "function") dest.cleanup = cleanup;
        active.add(dest);
        catchUp(dest);
      };
      try {
        const out = destination.setup({ subscribe: subscribe as never, getConfig: () => config });
        if (out && typeof (out as Promise<unknown>).then === "function") (out as Promise<void | (() => void)>).then(ready).catch((error) => { fail(error); remove(); });
        else ready(out as void | (() => void));
      } catch (error) { fail(error); remove(); }
      return remove;
    },
    getConfig: () => config,
  };

  const off = consent.subscribe(onConsent);
  onConsent();
  holder.analytics = bus;
  return {
    bus, installed: true,
    destroy() {
      destroyed = true;
      off();
      buffer.length = 0;
      for (const d of [...active]) { d.subs.clear(); d.cleanup?.(); }
      active.clear();
      names.clear();
      if (holder.analytics === bus) delete holder.analytics;
    },
  };
}
