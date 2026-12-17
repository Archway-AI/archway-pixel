// Internal inbound-origin provenance shared by `@archwayai/pixel/ga4` and `@archwayai/pixel/plugins`.
// WeakMap entries track event objects and their plugin-bus clones with zero size-cap eviction,
// automatic GC once events settle, and zero enumerable fields on serialized ArchwayEvent payloads.
// Active in-flight tracking keys strictly by the preallocated `event_id` so re-entrant emissions of
// the same `event_name` inside synchronous subscribers can never inherit another event's origin.
const originByEvent = new WeakMap<object, object>();
const activeOriginsByEventId = new Map<string, object>();

const movedFrom = new WeakMap<object, object>();

/** An event that moved to another session is a new object; it stays the same event to what keyed things by the old one (the Shopify layer's translations, an inbound origin). */
export function markMoved(to: object, from: object): void {
  movedFrom.set(to, movedFrom.get(from) ?? from);
}

export const firstObject = <T extends object>(event: T): T => (movedFrom.get(event) as T | undefined) ?? event;

export function pushActiveOrigin(layer: object, eventId: string): void {
  activeOriginsByEventId.set(eventId, layer);
}

export function popActiveOrigin(eventId: string): void {
  activeOriginsByEventId.delete(eventId);
}

export function setEventOrigin(event: object, layer: object): void {
  originByEvent.set(event, layer);
}

export function getEventOrigin(event: { readonly event_id?: string }): object | undefined {
  if (!event || typeof event !== "object") return undefined;
  const recorded = originByEvent.get(firstObject(event));
  if (recorded) return recorded;
  if (typeof event.event_id === "string") {
    return activeOriginsByEventId.get(event.event_id);
  }
  return undefined;
}

const localPaths = new WeakMap<object, string>();
/** The page path an event was captured on, when the path the event carries was cut. It stays on the page: a local rule (in-app targeting) reads it, and nothing serializes it. */
export const setLocalPath = (event: object, path: string): void => { localPaths.set(event, path); };
export const localPath = (event: object): string | undefined => localPaths.get(firstObject(event));
