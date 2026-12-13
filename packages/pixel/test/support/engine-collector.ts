// Standalone copy of the baseline Shopify-compatible collector validation rules. A body the collector would reject must fail a test here.
// Copied, not imported: this repo has no dependency on any collector implementation. When collector validation rules change, update this file.
const STANDARD = [
  "page_viewed", "product_viewed", "collection_viewed", "search_submitted", "product_added_to_cart", "product_removed_from_cart", "cart_viewed",
  "checkout_started", "checkout_contact_info_submitted", "checkout_address_info_submitted", "checkout_shipping_info_submitted", "payment_info_submitted", "checkout_completed",
];
export const MAX_BATCH_EVENTS = 100;
export const MAX_BODY_BYTES = 512 * 1024;
const MAX_DATA_BYTES = 32 * 1024;
const MAX_CONTEXT_BYTES = 8 * 1024;
const MAX_AGE_MS = 7 * 24 * 3_600_000;
const MAX_SKEW_MS = 5 * 60_000;

export class BatchError extends Error { constructor(readonly status: number, message: string) { super(message); } }
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const size = (v: unknown) => Buffer.byteLength(JSON.stringify(v ?? null));
const PII_KEYS = new Set(["email", "phone", "firstname", "lastname", "name", "address1", "address2", "zip", "postalcode", "street", "company", "token", "customer"]);
export function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (!isObject(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([k]) => !PII_KEYS.has(k.toLowerCase())).map(([k, v]) => [k, redact(v)]));
}

export type Collected = { eventId: string; name: string; clientId: string | null; sessionId: string | null; occurredAt: Date; context: Record<string, unknown>; data: Record<string, unknown> };

export function parseBatch(raw: unknown, now: Date): { token?: string; events: { index: number; event?: Collected; reason?: string }[] } {
  if (!isObject(raw)) throw new BatchError(400, "the body must be a JSON object");
  if (!isObject(raw.consent) || raw.consent.analytics !== true) throw new BatchError(403, "analytics consent is required");
  if (!Array.isArray(raw.events) || raw.events.length === 0) throw new BatchError(400, "events must be a non-empty array");
  if (raw.events.length > MAX_BATCH_EVENTS) throw new BatchError(413, `at most ${MAX_BATCH_EVENTS} events per batch`);
  const events = raw.events.map((e, index) => {
    const reason = problem(e, now);
    if (reason) return { index, reason };
    const x = e as Record<string, unknown>;
    return {
      index,
      event: {
        eventId: x.event_id as string, name: x.name as string, clientId: typeof x.clientId === "string" ? x.clientId.slice(0, 128) : null,
        sessionId: typeof x.sessionId === "string" ? x.sessionId.slice(0, 128) : null, occurredAt: new Date(x.timestamp as string),
        context: redact(isObject(x.context) ? x.context : {}) as Record<string, unknown>, data: redact(isObject(x.data) ? x.data : {}) as Record<string, unknown>,
      },
    };
  });
  return { token: typeof raw.token === "string" ? raw.token : undefined, events };
}

function problem(e: unknown, now: Date): string | null {
  if (!isObject(e)) return "not an object";
  if (typeof e.event_id !== "string" || !/^[A-Za-z0-9_.:-]{8,128}$/.test(e.event_id)) return "event_id must be 8 to 128 letters, digits or _ . : -";
  if (typeof e.name !== "string" || !STANDARD.includes(e.name)) return "name is not a standard event";
  if (typeof e.timestamp !== "string" || Number.isNaN(Date.parse(e.timestamp))) return "timestamp must be an ISO date";
  const t = Date.parse(e.timestamp);
  if (t > now.getTime() + MAX_SKEW_MS) return "timestamp is in the future";
  if (t < now.getTime() - MAX_AGE_MS) return "timestamp is older than 7 days";
  if (e.data !== undefined && (!isObject(e.data) || size(e.data) > MAX_DATA_BYTES)) return "data must be an object under 32 KB";
  if (e.context !== undefined && (!isObject(e.context) || size(e.context) > MAX_CONTEXT_BYTES)) return "context must be an object under 8 KB";
  return null;
}

/** What the engine would store for a body, or an error naming what it would refuse. A body is accepted only when the batch parses and every event is good. */
export function acceptEngineBody(body: unknown, now: Date = new Date()): Collected[] {
  const text = JSON.stringify(body);
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) throw new BatchError(413, "the body is too large");
  const parsed = parseBatch(JSON.parse(text), now);
  const bad = parsed.events.filter((e) => e.reason);
  if (bad.length) throw new BatchError(400, `rejected events: ${bad.map((b) => `#${b.index} ${b.reason}`).join("; ")}`);
  return parsed.events.map((e) => e.event!);
}
