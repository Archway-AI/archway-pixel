// Internal inbound-origin provenance shared by `@archwayai/pixel/ga4` and `@archwayai/pixel/plugins`.
// WeakMap entries track event objects and their plugin-bus clones with zero size-cap eviction,
// automatic GC once events settle, and zero enumerable fields on serialized ArchwayEvent payloads.
// Active in-flight tracking keys strictly by the preallocated `event_id` so re-entrant emissions of
// the same `event_name` inside synchronous subscribers can never inherit another event's origin.
const originByEvent = new WeakMap<object, object>();
const activeOriginsByEventId = new Map<string, object>();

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
  const recorded = originByEvent.get(event);
  if (recorded) return recorded;
  if (typeof event.event_id === "string") {
    return activeOriginsByEventId.get(event.event_id);
  }
  return undefined;
}
