// The Archway Event Spec, version 1: the canonical event definition.
// (docs/event-spec.md lists every deliberate difference). The TypeScript types (types.ts) and the published JSON Schema (scripts/emit-schema.mjs) are both
// derived from this file, so they cannot drift. It is imported at build time and by tests only; browser bundles import its types, not zod.
import { z } from "zod";

import { CUSTOM_NAME_SOURCE, ISO_4217, PROTOCOL_VERSION } from "./names.ts";
export { PROTOCOL_VERSION } from "./names.ts";
export const SCHEMA_ID = "https://schemas.archwayai.com/event-spec/1/event.json";

const id = z.string().min(1).max(128).regex(/^[A-Za-z0-9][A-Za-z0-9_.:-]*$/);
/** A shop's own identifier (a Shopify gid has slashes), kept as the shop wrote it. */
const ref = z.string().min(1).max(256);
/** An amount is an integer count of the currency's minor unit (cents for USD, yen for JPY, fils for KWD). One event has one `currency`; amounts end in `_minor`. */
const minor = z.int().nonnegative();
/** An ISO 4217 code. Typed as `string` (callers hold currencies as strings); the schema, and the browser check in validate.ts, accept only the codes in `ISO_4217`. */
const currency = z.enum(ISO_4217) as unknown as z.ZodString;

export const Product = z.object({
  product_id: ref, variant_id: z.string().optional(), sku: z.string().nullish(), name: z.string().optional(), brand: z.string().optional(), category: z.string().optional(),
  variant: z.string().optional(), price_minor: minor.optional(), quantity: z.int().positive().optional(), url: z.string().optional(), image_url: z.string().optional(),
  position: z.int().optional(), list_id: z.string().optional(), list_name: z.string().optional(), coupon: z.string().optional(),
}).meta({ id: "Product" });
const products = z.array(Product);

const Checkout = z.object({
  checkout_id: z.string().optional(), currency, value_minor: minor, subtotal_minor: minor.optional(), shipping_minor: minor.optional(), tax_minor: minor.optional(), discount_minor: minor.optional(),
  coupon: z.string().optional(), shipping_method: z.string().optional(), payment_type: z.string().optional(), products,
});
const promotion = z.object({ promotion_id: z.string().optional(), promotion_name: z.string().optional(), creative: z.string().optional(), slot: z.string().optional() });
const productOnly = z.object({ product: Product, currency: currency.optional() });

// Event families. A name here has documented properties; any other name is a custom event with free-form properties.
export const commerce = {
  product_viewed: productOnly,
  product_list_viewed: z.object({ list_id: z.string().optional(), list_name: z.string().optional(), list_type: z.enum(["collection", "category", "search", "recommendation", "other"]).optional(), currency: currency.optional(), products }),
  product_list_item_selected: z.object({ list_id: z.string().optional(), list_name: z.string().optional(), product: Product, currency: currency.optional() }),
  promotion_viewed: promotion,
  promotion_selected: promotion,
  search_submitted: z.object({ query: z.string(), currency: currency.optional(), products: products.optional() }),
  /** measurement.v1 `product_added`: `operation_id` is one intentional add (a retry keeps it), `cart_id` the cart. */
  product_added: z.object({ operation_id: ref.optional(), cart_id: ref.optional(), flow_id: z.string().nullish(), product: Product, currency: currency.optional() }),
  product_removed: z.object({ operation_id: ref.optional(), cart_id: ref.optional(), product: Product, currency: currency.optional() }),
  product_added_to_wishlist: z.object({ wishlist_id: z.string().optional(), product: Product, currency: currency.optional() }),
  cart_viewed: z.object({ cart_id: ref.optional(), currency, value_minor: minor, products }),
  coupon_applied: z.object({ coupon: z.string(), cart_id: ref.optional(), currency: currency.optional(), discount_minor: minor.optional() }),
  coupon_removed: z.object({ coupon: z.string(), cart_id: ref.optional() }),
  checkout_started: Checkout,
  checkout_contact_info_submitted: Checkout,
  checkout_address_info_submitted: Checkout,
  checkout_shipping_info_submitted: Checkout,
  payment_info_submitted: Checkout,
  /** measurement.v1 `purchase_observed`: the browser saw a purchase. It is an observation, never the financial fact. `conversion_key` is `order:<order_id>`. */
  purchase_observed: Checkout.extend({ conversion_key: ref, order_id: ref, is_first_order: z.boolean().optional() }),
  /** Server-only: a refund is a fact the server knows. The browser pixel refuses to send it. */
  refund_issued: z.object({ conversion_key: ref, order_id: ref, refund_id: ref, currency, value_minor: minor, products: products.optional() }),
};
export const lifecycle = {
  user_signed_up: z.object({ method: z.string().optional() }),
  user_logged_in: z.object({ method: z.string().optional() }),
  lead_submitted: z.object({ lead_type: z.string().optional(), form_id: z.string().optional(), currency: currency.optional(), value_minor: minor.optional() }),
  form_submitted: z.object({ form_id: z.string(), form_name: z.string().optional() }),
};
export const content = {
  video_started: z.object({ video_id: z.string(), title: z.string().optional(), provider: z.string().optional(), duration_s: z.number().optional() }),
  video_progress: z.object({ video_id: z.string(), percent: z.number().min(0).max(100), title: z.string().optional(), provider: z.string().optional() }),
  video_completed: z.object({ video_id: z.string(), title: z.string().optional(), provider: z.string().optional(), duration_s: z.number().optional() }),
  file_downloaded: z.object({ file_name: z.string(), file_extension: z.string().optional(), url: z.string().optional() }),
};
const messageBase = {
  channel: z.enum(["in_app", "feed", "push", "email", "sms"]).optional(),
  message_id: ref.optional(),
  campaign_id: ref.optional(),
  flow_id: ref.optional(),
  journey_id: ref.optional(),
  step_id: ref.optional(),
};
export const messaging = {
  message_impression: z.object(messageBase),
  message_clicked: z.object({ ...messageBase, url: z.string().optional(), link_id: ref.optional() }),
  message_dismissed: z.object({ ...messageBase, reason: z.string().optional() }),
};
export const experiment = {
  experiment_exposed: z.object({ experiment_id: ref, variant_id: ref, flag_key: z.string().optional(), is_holdout: z.boolean().optional(), assignment_source: z.string().optional() }),
};
export const EVENT_PROPERTIES = { ...commerce, ...lifecycle, ...content, ...messaging, ...experiment };

const state = z.enum(["granted", "denied", "unknown"]);
/** measurement.v1's four purposes (Consent Mode names), plus the Shopify categories they cannot express, the derived scope, and where the answer came from. */
export const Consent = z.object({
  policy_revision: id,
  analytics_storage: state, ad_storage: state, ad_user_data: state, ad_personalization: state,
  functionality_storage: state.optional().describe("Shopify's `preferences` category"),
  sale_of_data: state.optional().describe("granted = the visitor allows the sale or sharing of their data; GPC sets denied"),
  consent_scope: z.enum(["marketing", "analytics", "unknown", "denied"]).describe("The four-value Archway consent scope"),
  region: z.string().optional().describe("ISO 3166-1 alpha-2 country, or country-subdivision such as US-CA"),
  source: z.enum(["cmp", "shopify", "static", "unknown"]),
  gpc: z.boolean().optional().describe("Global Privacy Control was on"),
}).meta({ id: "Consent" });

const ClickIds = z.object({
  gclid: z.string().optional(), gbraid: z.string().optional(), wbraid: z.string().optional(), fbclid: z.string().optional(), fbc: z.string().optional(), fbp: z.string().optional(),
  ttclid: z.string().optional(), epik: z.string().optional(), sccid: z.string().optional(), sclid: z.string().optional(), msclkid: z.string().optional(), twclid: z.string().optional(), rdt_cid: z.string().optional(),
  aleid: z.string().optional(), alart: z.string().optional(), gcl_aw: z.string().optional(), ga: z.string().optional(), ttp: z.string().optional(), kx: z.string().optional(),
}).meta({ id: "ClickIds" });

const DeviceContext = z.object({
  id: z.string().optional(),
  platform: z.enum(["web", "ios", "android", "other"]).optional(),
  os_version: z.string().optional(),
  app_version: z.string().optional(),
  push_token: z.string().optional(),
  push_permission: z.enum(["granted", "denied", "provisional", "not_determined"]).optional(),
}).meta({ id: "DeviceContext" });

const AdId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const Campaign = z.object({
  source: z.string().optional(), medium: z.string().optional(), name: z.string().optional(), term: z.string().optional(), content: z.string().optional(),
  utm_id: AdId.optional(), ad_id: AdId.optional(), adset_id: AdId.optional(), campaign_id: AdId.optional(), placement: AdId.optional(),
}).meta({ id: "Campaign" });
/** A touch starts a session, and each new campaign, ad or click URL within one. `referrer_origin` is null for a same-site referrer. */
const Touch = z.object({ id, at: z.iso.datetime(), landing_path: z.string(), referrer_origin: z.string().nullable() }).meta({ id: "Touch" });

/** `page_path` and `referrer_origin` are measurement.v1's sanitized route and referrer: no query string, no fragment. */
export const Context = z.object({
  page_path: z.string(), referrer_origin: z.string().nullable(),
  page_title: z.string().optional(),
  campaign: Campaign.optional().describe("The UTM fields and ad ids of the touch this event belongs to, whole: never mixed from two touches"),
  touch: Touch.optional().describe("The visit or campaign URL this event belongs to"),
  click_ids: ClickIds.optional().describe("Present only when marketing consent was on at capture"),
  device: DeviceContext.optional(),
  user_agent: z.string(), locale: z.string(),
  library: z.object({ name: z.string(), version: z.string() }),
}).meta({ id: "Context" });

/** `instance_id` is the first-party client id. `user_id` is null until identify. Each is null when unavailable or prohibited. */
export const Identity = z.object({ instance_id: id.nullable(), session_id: id.nullable(), user_id: z.string().nullable() }).meta({ id: "Identity" });

const base = {
  protocol_version: z.literal(PROTOCOL_VERSION),
  event_id: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/).describe("A bare lowercase UUID, made in the browser, stable across retries"),
  occurred_at: z.iso.datetime(),
  sequence: z.int().positive().describe("Order of this event within its session, from 1"),
  tenant_id: id.describe("Untrusted public label; the collector assigns the real tenant"),
  source: z.enum(["web", "ios", "android", "server", "shopify_checkout"]),
  environment: z.enum(["test", "preview", "production"]),
  build: id,
  identity: Identity, context: Context, consent: Consent,
};
const props = z.record(z.string(), z.unknown());

const page = z.object({ ...base, type: z.literal("page"), event_name: z.literal("page_view"), properties: z.object({ name: z.string().optional(), category: z.string().optional() }).catchall(z.unknown()) });
const screen = z.object({ ...base, type: z.literal("screen"), event_name: z.literal("screen_view"), properties: z.object({ name: z.string().optional(), category: z.string().optional() }).catchall(z.unknown()) });
const identify = z.object({ ...base, type: z.literal("identify"), event_name: z.literal("identify"), properties: z.object({ traits: props.optional() }) });
const alias = z.object({ ...base, type: z.literal("alias"), event_name: z.literal("alias"), properties: z.object({ previous_id: z.string() }) });
const group = z.object({ ...base, type: z.literal("group"), event_name: z.literal("group"), properties: z.object({ group_id: z.string(), traits: props.optional() }) });
const consent = z.object({ ...base, type: z.literal("consent"), event_name: z.literal("consent_changed"), properties: z.object({ action: z.string().optional() }).catchall(z.unknown()) });

/** Every track event is either a documented name with its documented properties, or a custom event: a name that matches the custom pattern and is not a documented name. */
const familyTracks = Object.entries(EVENT_PROPERTIES).map(([name, properties]) => z.object({ ...base, type: z.literal("track"), event_name: z.literal(name), properties }));
const customTrack = z.object({ ...base, type: z.literal("track"), event_name: z.string().regex(new RegExp(CUSTOM_NAME_SOURCE)), properties: props });

/** The closed event: the taxonomy and the property shapes are part of the schema. */
export const Event = z.union([...familyTracks, customTrack, page, screen, identify, alias, group, consent]).meta({ id: "ArchwayEvent", title: "Archway Event Spec 1" });
/** The envelope alone: every field of an event with its properties left free-form. The TypeScript type of an event derives from this (the typed properties are `EventProperties`, used by `track`). */
export const EventEnvelope = z.discriminatedUnion("type", [
  z.object({ ...base, type: z.literal("track"), event_name: z.string(), properties: props }), page, screen, identify, alias, group, consent,
]);

/** A request. `consent` is the answer that released the batch; each event keeps the consent it was captured under. */
export const Batch = z.object({
  protocol_version: z.literal(PROTOCOL_VERSION), request_id: id, token: z.string().optional(), sent_at: z.iso.datetime(),
  consent: Consent, events: z.array(Event).min(1).max(100),
}).meta({ id: "ArchwayBatch" });
