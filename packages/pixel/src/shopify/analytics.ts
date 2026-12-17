// `analytics`, the object Shopify's customer-events API gives a pixel: `subscribe(name, callback)` and `publish(name, data)`, over the core pixel.
//
// There is one path from the core to a subscriber. Every core event reaches `route`, which turns it into a Shopify envelope (once, whichever subscribers hear it).
// Consent gates the path as Shopify's does for web pixels (docs/compat.md section 10): a subscriber hears nothing until analytics is allowed, then the events held
// meanwhile, then each event as it happens, and nothing after a "no". A subscriber registered with `{ consentExempt: true }` hears every event at once. An event this layer published
// reaches its subscribers with the payload the publisher gave (checkout events keep their email and address, which stay on the page), and the core's own
// copy of it is held back by its id, so no subscriber hears it twice. An event that began in the core (a Hydrogen bus event, a `pixel.track` call) is
// translated by the registry: a standard event when the table has a row for it, a custom event (name and properties as they are) when it has not.
// Identify, alias, group and consent events are not Shopify customer events and are not delivered.
import { randomId } from "../cookies.ts";
import { firstObject } from "../provenance.ts";
import { isEventName } from "../spec/names.ts";
import type { ConsentSnapshot } from "../consent.ts";
import type { Pixel, SubscribeOptions } from "../pixel.ts";
import type { ArchwayEvent } from "../spec/types.ts";
import { pixelContext } from "./context.ts";
import { isStandardEvent, REGISTRY, SHOPIFY_NAME_OF_CORE } from "./registry.ts";
import type { StandardEventDataMap, StandardEventName, ShopifyCustomEvent, ShopifyEvent, ShopifyStandardEvent } from "./types.ts";

export type ShopifyAnalyticsOptions = {
  window?: Window;
  /** The currency of an event that carries no money of its own (an empty cart). Default: `window.Shopify.currency.active`. */
  currency?: string;
  /** Shopify lets only the platform publish standard events. This layer also accepts them (default true): a headless shop's checkout script publishes them. */
  publishStandard?: boolean;
  /** Makes the id of a published event. Default: a random UUID. */
  newId?: () => string;
};

export type ShopifyAnalytics = {
  /**
   * Returns a promise, as Shopify's does. There is no unsubscribe: `destroy()` drops every subscription.
   * A callback is called only while the visitor allows analytics, and after the answer it gets the events held until then. `{ consentExempt: true }` (not part of Shopify's API)
   * lifts that for code that sends nothing off the page or gates itself.
   */
  subscribe<N extends StandardEventName>(name: N, callback: (event: ShopifyStandardEvent<N>) => void, options?: SubscribeOptions): Promise<undefined>;
  subscribe(name: "all_standard_events", callback: (event: ShopifyStandardEvent) => void, options?: SubscribeOptions): Promise<undefined>;
  subscribe(name: "all_custom_events", callback: (event: ShopifyCustomEvent) => void, options?: SubscribeOptions): Promise<undefined>;
  subscribe(name: "all_events", callback: (event: ShopifyEvent) => void, options?: SubscribeOptions): Promise<undefined>;
  subscribe(name: string, callback: (event: ShopifyCustomEvent) => void, options?: SubscribeOptions): Promise<undefined>;
  /** A standard name takes its documented `data`; any other name is a custom event and `data` becomes its `customData`. */
  publish<N extends StandardEventName>(name: N, data: StandardEventDataMap[N], options?: { id?: string }): void;
  publish(name: string, customData?: unknown, options?: { id?: string }): void;
  /** The core pixel's consent snapshot (not part of Shopify's API). */
  readonly consent: ConsentSnapshot;
  destroy(): void;
};

type Callback = (event: never) => void;
/** The subscription names an event is delivered to. */
export const eventKeys = (event: ShopifyEvent): Set<string> => new Set([event.name, "all_events", "type" in event ? "all_standard_events" : "all_custom_events"]);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

export function createShopifyAnalytics(pixel: Pixel, options: ShopifyAnalyticsOptions = {}): ShopifyAnalytics {
  const { window: win = window, currency, publishStandard = true, newId = randomId } = options;
  const gated = new Map<string, Set<Callback>>(); // hear events only while analytics is allowed
  const exempt = new Map<string, Set<Callback>>(); // hear every event at once
  const own = new Map<string, ShopifyEvent>();
  const translated = new WeakMap<ArchwayEvent, ShopifyEvent | null>(); // an event is translated once, however many subscribers and replays it reaches
  const ctx = () => ({ currency: currency ?? (win as { Shopify?: { currency?: { active?: string } } }).Shopify?.currency?.active });
  const open = () => { const c = pixel.consent; return c.decided && c.categories.analytics; };
  const need = () => !pixel.consent.decided || exempt.size + gated.size > 0;

  const dispatch = (event: ShopifyEvent, subscribers: Map<string, Set<Callback>>) => {
    if (!subscribers.size) return;
    for (const key of eventKeys(event)) {
      for (const callback of [...(subscribers.get(key) ?? [])]) {
        if (subscribers === gated && !open()) return; // a callback may have withdrawn analytics: the rest hear nothing more
        try { (callback as (e: ShopifyEvent) => void)(event); } catch (error) { queueMicrotask(() => { throw error; }); }
      }
    }
  };
  const envelope = (e: ArchwayEvent) => ({ id: e.event_id, timestamp: e.occurred_at, clientId: e.identity.instance_id ?? pixel.clientId, context: pixelContext(win) });

  const translate = (e: ArchwayEvent): ShopifyEvent | null => {
    if (e.type !== "page" && e.type !== "screen" && e.type !== "track") return null;
    const base = envelope(e);
    const mine = own.get(e.event_id);
    own.delete(e.event_id);
    if (mine) return { ...mine, ...base, ...("type" in mine ? { seq: e.sequence } : {}) } as ShopifyEvent;
    const coreName = e.type === "page" ? "page_view" : e.event_name;
    const name = Object.hasOwn(SHOPIFY_NAME_OF_CORE, coreName) ? SHOPIFY_NAME_OF_CORE[coreName] : undefined;
    const data = name ? REGISTRY[name].fromCore(e.properties, ctx()) : null;
    return name && data ? { ...base, name, data, seq: e.sequence, type: "standard" } as ShopifyEvent : { ...base, name: e.event_name, customData: e.properties };
  };
  const route = (subscribers: Map<string, Set<Callback>>) => (e: ArchwayEvent) => {
    if (!need()) return;
    const key = firstObject(e); // an event that moved to another session is still the one translated
    if (!translated.has(key)) { let t: ShopifyEvent | null = null; try { t = translate(e); } catch { /* an event the translation cannot take (a bad payload) reaches no Shopify subscriber, and nothing else */ } translated.set(key, t); }
    let event = translated.get(key);
    if (event && key !== e) { // the event moved to another session: one event id carries the values the core event carries
      event = { ...event, clientId: e.identity.instance_id ?? pixel.clientId, ...("type" in event ? { seq: e.sequence } : {}) } as ShopifyEvent;
      translated.set(key, event);
    }
    if (event) dispatch(event, subscribers);
  };
  // The core applies consent: it calls the first listener for every event, and the second only while analytics is allowed (and replays what was held).
  const unsubscribe = [pixel.subscribe("all_events", route(exempt), { consentExempt: true }), pixel.subscribe("all_events", route(gated))];

  return {
    subscribe: ((name: string, callback: Callback, opts?: SubscribeOptions) => {
      const subscribers = opts?.consentExempt === true ? exempt : gated;
      const set = subscribers.get(name) ?? new Set<Callback>();
      set.add(callback);
      subscribers.set(name, set);
      return Promise.resolve(undefined);
    }) as ShopifyAnalytics["subscribe"],
    publish: ((name: string, data?: unknown, opts: { id?: string } = {}) => {
      const standard = isStandardEvent(name);
      if (standard && !publishStandard) return;
      const id = opts.id ?? newId();
      const entry = standard ? (REGISTRY[name] as { core: string; toCore(d: unknown, c: object): Record<string, unknown> | null }) : undefined;
      const props = entry ? entry.toCore(data, ctx()) : isRecord(data) ? data : { value: data };
      if (need()) own.set(id, standard ? { id, name, data, type: "standard" } as unknown as ShopifyEvent : { id, name, customData: data } as ShopifyEvent);
      try {
        if (props) {
          const core = entry?.core ?? name;
          if (name === "page_viewed") pixel.page(props, { id });
          else if (isEventName(core)) (pixel.track as (n: string, p: Record<string, unknown>, o: { id: string }) => unknown)(core, props, { id });
          else pixel.custom(core, props, { id });
        }
      } catch { /* the core refuses it (a server-only name): the page's subscribers still hear it below */ }
      const pending = own.get(id);
      if (pending) { // no core event was made: nothing is collected, and subscribers get the event as published, under the same consent rule (an event held for an unknown answer is not replayed)
        own.delete(id);
        const event = { ...pending, timestamp: new Date().toISOString(), clientId: pixel.clientId, context: pixelContext(win), ...("type" in pending ? { seq: 0 } : {}) } as ShopifyEvent;
        dispatch(event, exempt);
        if (open()) dispatch(event, gated);
      }
    }) as ShopifyAnalytics["publish"],
    get consent() { return pixel.consent; },
    destroy() { for (const off of unsubscribe) off(); gated.clear(); exempt.clear(); own.clear(); },
  };
}
