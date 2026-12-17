// The pixel core: the Archway Event Spec's verbs (track, page, identify, alias, group, consent) over a consent-gated, batching, first-party transport.
//
// An event is captured whole, once, at the moment it happens: its id, time, sequence, identity, consent block and context are fixed then and never
// rewritten when it is sent or retried (measurement.v1 requires this). Consent gates the queue and the subscribers alike: unknown consent holds events in memory
// (never in storage) and holds them back from subscribers, a "no" to analytics empties both, a "yes" sends the queue and replays the held events to subscribers
// (Shopify's rule for web pixels, docs/compat.md section 10). A subscriber registered as `consentExempt` hears every event at once. Marketing data (click ids)
// is in an event only when marketing consent was on at capture.
import { parseCampaign, parseClickIds, withMetaCookies } from "./clickids.ts";
import { capGpc, consentBlock, shopifyConsent } from "./consent.ts";
import type { ConsentSnapshot, ConsentSource } from "./consent.ts";
import { randomId } from "./cookies.ts";
import { createIdentity, eventTouch, safePath } from "./identity.ts";
import type { ClientIdSource, Touch } from "./identity.ts";
import { markMoved, setLocalPath } from "./provenance.ts";
import { PROTOCOL_VERSION, sanitizeId, SERVER_ONLY_EVENTS } from "./spec/names.ts";
import { customProblem, trackProblem } from "./spec/validate.ts";
import type { ArchwayBatch, ArchwayEvent, EventProperties, FamilyEventName } from "./spec/types.ts";
import { browserTransport, MAX_REQUEST_BYTES } from "./transport.ts";
import type { Transport } from "./transport.ts";
import { VERSION } from "./version.ts";

/** Turns a batch into the request body. Return null to send nothing (an encoder drops events its destination cannot take). Default: the batch as is. */
export type Encoder = (batch: ArchwayBatch) => unknown;

export type PixelConfig = {
  /** The shop's first-party collector, e.g. "/api/collect" or "https://shop.example.com/api/collect". */
  collector: string;
  /** The shop's storefront access token (or any public write key). The collector names the shop by it. */
  token?: string;
  /** A public label for the tenant. The collector assigns the real one; this one is untrusted. Default "default". */
  tenantId?: string;
  environment?: "test" | "preview" | "production";
  /** Warn in the console when an invalid event is dropped (an unknown name, a `*_minor` that is not an integer, a currency that is not ISO 4217). Default: on unless `environment` is "production". */
  debug?: boolean;
  /** The build or release of the site. Default "0". */
  build?: string;
  /** Where consent comes from. Default: `window.Shopify.customerPrivacy` (Archway CMP or Shopify's own script). */
  consent?: ConsentSource;
  /** Events per request (default 20), wait before a partial batch is sent in ms (default 2000), unsent events kept (default 200). */
  batchSize?: number;
  flushMs?: number;
  maxQueue?: number;
  /** A session ends after this much quiet (default 30 minutes). */
  sessionMs?: number;
  /** Domain for the `_archway_cid` and Meta cookies, to share them across subdomains (e.g. ".example.com"). */
  cookieDomain?: string;
  /** Shapes the request body. The Shopify layer supplies the one the engine's collector takes. */
  encode?: Encoder;
  /** Test seams. */
  transport?: Transport;
  now?: () => number;
  newId?: () => string;
  window?: Window;
};

export type Listener = (event: ArchwayEvent) => void;
/** `consentExempt`: this listener hears every event at once, whatever the visitor's answer. Only for code that sends nothing off the page, or that is itself gated. Default false. */
export type SubscribeOptions = { consentExempt?: boolean };
export type EventOptions = { id?: string; occurredAt?: Date };

export type Pixel = {
  /**
   * A documented event takes its documented properties. The name must be one of the spec's (`EVENT_NAMES`); a custom event goes through `custom`.
   * An invalid event (an unknown name, a `*_minor` that is not a non-negative integer, a `currency` that is not an ISO 4217 code) is dropped alone, with a console warning unless
   * `environment` is "production" (or `debug` is false). It is not queued or published; the returned event is the refused one, with `sequence` 0.
   */
  track<N extends Exclude<FamilyEventName, "refund_issued">>(name: N, properties: EventProperties[N], opts?: EventOptions): ArchwayEvent;
  /** An event of your own: a name that is not one of the spec's (a letter, then up to 63 letters, digits and `_ . : -`), with free-form properties. A bad name is dropped like an invalid `track`. */
  custom(name: string, properties?: Record<string, unknown>, opts?: EventOptions): ArchwayEvent;
  page(properties?: { name?: string; category?: string } & Record<string, unknown>, opts?: EventOptions): ArchwayEvent;
  screen(properties?: { name?: string; category?: string } & Record<string, unknown>, opts?: EventOptions): ArchwayEvent;
  /** Names the visitor. Later events carry `identity.user_id`. */
  identify(userId: string, traits?: Record<string, unknown>, opts?: EventOptions): ArchwayEvent;
  alias(userId: string, previousId?: string, opts?: EventOptions): ArchwayEvent;
  group(groupId: string, traits?: Record<string, unknown>, opts?: EventOptions): ArchwayEvent;
  /**
   * `all_events` receives every event. Returns the unsubscribe function. A listener hears nothing while the visitor's answer is unknown, then the events held meanwhile
   * once analytics is allowed, then each event as it happens; it hears nothing after a "no" to analytics. Pass `{ consentExempt: true }` to hear every event at once.
   */
  subscribe(name: string, listener: Listener, options?: SubscribeOptions): () => void;
  /** Sends what is queued now, if consent allows. Resolves when the requests are done. */
  flush(): Promise<void>;
  readonly consent: ConsentSnapshot;
  readonly clientId: string;
  /** Where the client id came from: a cookie that was there, one this pixel wrote, or memory only. */
  readonly clientIdSource: ClientIdSource;
  readonly sessionId: string;
  /** The newest touches (visits or campaign URLs), newest first: at most 10, none older than 28 days. Click ids are in them only with marketing consent. */
  readonly touches: readonly Touch[];
  /** Events waiting for consent or for a send. */
  readonly pending: number;
  destroy(): void;
};

const origin = (url: string): string | null => { try { return url ? new URL(url).origin : null; } catch { return null; } };

export function createPixel(config: PixelConfig): Pixel {
  const { window: win = window, now = Date.now, newId = randomId, transport = browserTransport, encode = (b: ArchwayBatch) => b, batchSize = 20, flushMs = 2000, maxQueue = 200 } = config;
  const consentSource = config.consent ?? shopifyConsent(win);
  const identity = createIdentity({ doc: win.document, now, sessionMs: config.sessionMs ?? 30 * 60_000, cookieDomain: config.cookieDomain, newId });

  type Entry = { fn: Listener; exempt: boolean };
  const listeners = new Map<string, Set<Entry>>();
  let listenerCount = 0;
  let held: ArchwayEvent[] = []; // captured while the answer was unknown: subscribers that wait for consent have not heard them
  const queue: ArchwayEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoff = 0;
  let inflight: Promise<void> = Promise.resolve();
  let unloading = false;
  let userId: string | null = null;
  const readConsent = () => capGpc(consentSource.read(), win);
  let last: ConsentSnapshot = readConsent();
  let lastKey = "";
  let lastSnap = ""; // the answer as last applied
  let lastSearch = "";
  let recheck = false; // the consent changed: the page's URL is read again
  let withdrawals = 0; // analytics withdrawn so far: a request that began before one does not come back
  let clickLoss = 0; // marketing or analytics withdrawn so far: a request that began before one comes back without click ids

  const marketing = () => last.categories.marketing && !last.gpc;
  /** An unsent event loses its click ids when marketing is not allowed. */
  const noClicks = (e: ArchwayEvent): ArchwayEvent => (e.context.click_ids ? { ...e, context: { ...e.context, click_ids: undefined } } as ArchwayEvent : e);
  const sendable = () => last.decided && last.categories.analytics;
  const blocked = () => last.decided && !last.categories.analytics;

  const schedule = () => {
    if (!sendable() || !queue.length || timer !== undefined) return;
    if (queue.length >= batchSize) { void flush(); return; }
    timer = setTimeout(() => { timer = undefined; void flush(); }, backoff || flushMs);
  };

  /** Takes events from the queue while they fit one request. */
  const take = (): ArchwayEvent[] => {
    const out: ArchwayEvent[] = [];
    let bytes = 1200; // the batch's own fields and its consent block
    while (queue.length && out.length < batchSize) {
      let size: number;
      try { size = JSON.stringify(queue[0]).length + 2; } catch { queue.shift(); continue; } // an event that cannot be serialised (a cycle, a BigInt) is dropped
      if (out.length && bytes + size > MAX_REQUEST_BYTES) break;
      bytes += size;
      out.push(queue.shift()!);
    }
    return out;
  };

  /** Encodes the batch. If the encoder throws, one bad event must not take the batch with it: find the events it cannot take, and encode the rest. */
  const encodeEach = (request: Omit<ArchwayBatch, "events">, events: ArchwayEvent[]): unknown => {
    const batch = (list: ArchwayEvent[]) => ({ ...request, events: list }) as ArchwayBatch;
    try { return encode(batch(events)); } catch {
      const good = events.filter((e) => { try { encode(batch([e])); return true; } catch { return false; } });
      return good.length ? encode(batch(good)) : null; // a throw here lands in flush's catch: those events are dropped
    }
  };

  function flush(): Promise<void> {
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    inflight = inflight.then(async () => {
      while ((sync(), sendable()) && queue.length) {
        let events: ArchwayEvent[] = [];
        let result: "ok" | "retry" | "drop";
        const gone = withdrawals, lost = clickLoss;
        try {
          events = take();
          const request = { protocol_version: PROTOCOL_VERSION, request_id: newId(), token: config.token, sent_at: new Date(now()).toISOString(), consent: consentBlock(last) } as const;
          const body = encodeEach(request, events);
          result = body === null ? "ok" : await transport(config.collector, JSON.stringify(body), { unloading }).catch(() => "retry" as const);
        } catch {
          result = "drop"; // an event that cannot be serialised or encoded (a cycle, a BigInt, a bad payload) is dropped, so it cannot stop every later send
        }
        if (result === "retry") {
          if (!sendable() || gone !== withdrawals) return; // the visitor withdrew while the request was out: the events do not come back
          queue.unshift(...(marketing() && lost === clickLoss ? events : events.map(noClicks)));
          while (queue.length > maxQueue) queue.shift();
          backoff = Math.min((backoff || flushMs) * 2, 30_000);
          schedule();
          return;
        }
        backoff = 0;
      }
    }).catch(() => undefined); // nothing here may leave the chain rejected
    return inflight;
  }

  /** Calls the listeners of an event. `late` is a replay of a held event: only the listeners that waited for consent hear it. */
  const emit = (event: ArchwayEvent, late = false) => {
    if (!listenerCount) return;
    let heard = event; // a listener may withdraw consent: the answer is checked before each one, and a later one gets what the answer allows
    for (const key of new Set([event.event_name, "all_events"])) {
      for (const l of [...(listeners.get(key) ?? [])]) {
        if (l.exempt ? late : !sendable()) continue; // a replay is for the ones that waited; every one of them, however late in the list, is asked again
        if (!marketing() && heard.context.click_ids) { heard = noClicks(heard); markMoved(heard, event); }
        try { l.fn(heard); } catch (error) { queueMicrotask(() => { throw error; }); } // one subscriber's mistake stops neither the others nor the send
      }
    }
  };

  const debug = config.debug ?? (config.environment ?? "production") !== "production";
  /** An event the pixel refuses: not queued, not published. It comes back so a caller that reads the result does not crash. */
  function refuse(eventName: string, properties: Record<string, unknown>, problem: string, opts: EventOptions = {}): ArchwayEvent {
    // eslint-disable-next-line no-console -- the dev-mode warning is the feature
    if (debug) console.warn(`[archway-pixel] dropped ${eventName}: ${problem}`);
    return {
      protocol_version: PROTOCOL_VERSION, event_id: opts.id ?? newId(), occurred_at: new Date(opts.occurredAt?.getTime() ?? now()).toISOString(), sequence: 0,
      tenant_id: config.tenantId ?? "default", source: "web", environment: config.environment ?? "production", build: config.build ?? "0", type: "track", event_name: eventName,
      identity: { instance_id: identity.clientId, session_id: identity.session.id, user_id: userId },
      context: { page_path: safePath(win.location.pathname), referrer_origin: null, user_agent: win.navigator.userAgent, locale: win.navigator.language, library: { name: "@archwayai/pixel", version: VERSION } },
      consent: consentBlock(last), properties,
    } as ArchwayEvent;
  }

  /** Fixes an event's whole state at this moment and publishes it. */
  function capture(type: ArchwayEvent["type"], eventName: string, properties: Record<string, unknown>, opts: EventOptions = {}): ArchwayEvent {
    sync();
    identity.touch();
    const q = win.location.search;
    if (!blocked() && (!identity.session.touch || recheck || (q && q !== lastSearch))) { identity.capture({ clickIds: parseClickIds(q), campaign: parseCampaign(q) }, recheck && q === lastSearch); lastSearch = q; recheck = false; } // a "no" to analytics captures no touch
    const block = consentBlock(last);
    const t = now();
    const s = identity.session;
    const clickIds = block.ad_storage === "granted" && !blocked() ? withMetaCookies(win.document, s.clickIds, t, true, config.cookieDomain) : undefined;
    const path = win.location.pathname;
    const shown = safePath(path); // a cut path is on a page whose title can hold the same private code or an order number: the title stays on the page too
    const event = {
      protocol_version: PROTOCOL_VERSION, event_id: opts.id ?? newId(), occurred_at: new Date(opts.occurredAt?.getTime() ?? t).toISOString(), sequence: identity.nextSequence(),
      tenant_id: config.tenantId ?? "default", source: "web", environment: config.environment ?? "production", build: config.build ?? "0",
      type, event_name: eventName,
      identity: { instance_id: identity.clientId, session_id: s.id, user_id: userId },
      context: {
        page_path: shown, referrer_origin: origin(win.document.referrer), page_title: (shown === path && win.document.title) || undefined, ...eventTouch(s.touch), click_ids: clickIds,
        user_agent: win.navigator.userAgent, locale: win.navigator.language, library: { name: "@archwayai/pixel", version: VERSION },
      },
      consent: block, properties,
    } as ArchwayEvent;
    setLocalPath(event, path);
    emit(event);
    // A subscriber may have changed the answer inside emit(): look again. Analytics withdrawn: nothing is queued. Marketing withdrawn: the queued copy loses its click ids.
    const kept = marketing() ? event : noClicks(event);
    if (kept !== event) markMoved(kept, event);
    if (!sendable() && !blocked()) { held.push(kept); while (held.length > maxQueue) held.shift(); } // the answer is unknown: gated subscribers hear it when it is
    if (!blocked()) {
      queue.push(kept);
      while (queue.length > maxQueue) queue.shift();
      schedule();
    }
    return event;
  }

  const apply = () => {
    last = readConsent();
    lastSnap = JSON.stringify(last);
    recheck = true;
    const key = JSON.stringify([last.decided, last.categories, last.region]);
    const changed = lastKey !== "" && key !== lastKey; // the first read is the starting point, not a change
    lastKey = key;
    if (!last.decided) identity.suspend(); // unknown again: nothing more is stored; queued events wait, and the stored record is left as it is
    if (blocked()) { withdrawals++; clickLoss++; queue.length = 0; held = []; identity.forget(); return; }
    if (sendable()) {
      if (!marketing()) clickLoss++;
      const move = identity.persist(marketing());
      const moved = new Map<ArchwayEvent, ArchwayEvent>(); // events captured before the answer move to the stored session, as new events: the queue and the held list share them
      const adopt = (e: ArchwayEvent) => { let n = moved.get(e); if (!n) { n = move(e); if (n !== e) markMoved(n, e); moved.set(e, n); } return n; };
      for (let i = 0; i < queue.length; i++) queue[i] = adopt(queue[i]!);
      held = held.map(adopt);
      if (!marketing()) for (let i = 0; i < queue.length; i++) queue[i] = noClicks(queue[i]!); // queued, unsent events lose click ids when marketing is withdrawn
      const waiting = held; held = [];
      for (const e of waiting) { if (!sendable()) break; emit(e, true); } // the answer is "yes": replay, in order, what gated subscribers have not heard; a callback that withdraws stops it
      if (changed && last.decided) capture("consent", "consent_changed", { action: "update" });
      schedule();
    }
  };
  /** Reads the answer again: another tab may have changed it, and a tab that stays visible hears nothing. Once per step (an event, a request), never in a loop; a change is applied as if it had been announced. */
  function sync() { const next = JSON.stringify(readConsent()); if (next !== lastSnap) apply(); }
  const onShow = sync;
  const unsubscribeConsent = consentSource.subscribe(apply);
  apply();

  const onHide = () => { if (win.document.visibilityState === "hidden") { unloading = true; void flush().finally(() => { unloading = false; }); } };
  win.document.addEventListener("visibilitychange", onHide);
  win.addEventListener("pagehide", onHide);
  // Another tab may have changed the answer while this one slept: read it again when the page comes back. An unchanged answer does nothing.
  const onVisible = () => { if (win.document.visibilityState === "visible") onShow(); };
  win.document.addEventListener("visibilitychange", onVisible);
  win.addEventListener("pageshow", onShow);

  return {
    track: ((name: string, properties: Record<string, unknown> = {}, opts?: EventOptions) => {
      if (SERVER_ONLY_EVENTS.includes(name)) throw new TypeError(`${name} is reported by the server, not the browser`);
      const problem = trackProblem(name, properties);
      return problem ? refuse(name, properties, problem, opts) : capture("track", name, properties, opts);
    }) as Pixel["track"],
    custom(name, properties = {}, opts) {
      const problem = customProblem(name);
      return problem ? refuse(String(name), properties, problem, opts) : capture("track", name, properties, opts);
    },
    page: (properties = {}, opts) => capture("page", "page_view", properties, opts),
    screen: (properties = {}, opts) => capture("screen", "screen_view", properties, opts),
    identify(id, traits, opts) {
      const clean = sanitizeId(id), p = traits ? { traits } : {};
      if (!clean) return refuse("identify", p, "invalid user_id", opts);
      userId = clean;
      return capture("identify", "identify", p, opts);
    },
    alias(id, previousId, opts) {
      const clean = sanitizeId(id);
      const previous = sanitizeId(previousId === undefined ? userId ?? identity.clientId : previousId);
      if (!clean || !previous) return refuse("alias", {}, "invalid id", opts);
      userId = clean;
      return capture("alias", "alias", { previous_id: previous }, opts);
    },
    group: (groupId, traits, opts) => capture("group", "group", { group_id: groupId, ...(traits ? { traits } : {}) }, opts),
    subscribe(name, listener, options) {
      const set = listeners.get(name) ?? new Set<Entry>();
      const entry: Entry = { fn: listener, exempt: options?.consentExempt === true };
      set.add(entry);
      listeners.set(name, set);
      listenerCount += 1;
      return () => { if (set.delete(entry)) listenerCount -= 1; };
    },
    flush,
    get consent() { sync(); return last; }, // the answer now: another tab may have changed it since the last event
    get clientId() { return identity.clientId; },
    get clientIdSource() { return identity.clientIdSource; },
    get sessionId() { return identity.session.id; },
    get touches() { return identity.touches; },
    get pending() { return queue.length; },
    destroy() {
      unsubscribeConsent();
      win.document.removeEventListener("visibilitychange", onHide);
      win.removeEventListener("pagehide", onHide);
      win.document.removeEventListener("visibilitychange", onVisible);
      win.removeEventListener("pageshow", onShow);
      if (timer !== undefined) clearTimeout(timer);
      queue.length = 0;
      held = [];
    },
  };
}
