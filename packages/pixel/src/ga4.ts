// GA4 ecommerce naming for dataLayer pushes (an optional module: `@archwayai/pixel/ga4`). Event and parameter names are from Google's GA4 events reference,
// https://developers.google.com/analytics/devguides/collection/ga4/reference/events (see docs/compat.md). Amounts become decimals; GA4 `value` is the items' total
// without shipping or tax, so it is `subtotal_minor` when the event has one.
import { toDecimal, toMinor } from "./money.ts";
import type { Pixel } from "./pixel.ts";
import type { PixelPlugin } from "./plugins.ts";
import { getEventOrigin, popActiveOrigin, pushActiveOrigin, setEventOrigin } from "./provenance.ts";
import type { ArchwayEvent, Product } from "./spec/types.ts";

export type Ga4Event = { event: string; params: Record<string, unknown> };
type Props = Record<string, unknown> & { currency?: string; products?: Product[]; product?: Product };

const dec = (minor: unknown, currency: string | undefined) => (typeof minor === "number" && currency ? toDecimal(minor, currency) : undefined);
const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));

export function ga4Item(p: Product, currency: string | undefined, index?: number) {
  return drop({
    item_id: p.sku ?? p.product_id, item_name: p.name, item_brand: p.brand, item_category: p.category, item_variant: p.variant, price: dec(p.price_minor, currency),
    quantity: p.quantity, index: p.position ?? index, item_list_id: p.list_id, item_list_name: p.list_name, coupon: p.coupon,
  });
}

const items = (p: Props) => (p.products ?? (p.product ? [p.product] : [])).map((x, i) => ga4Item(x, p.currency, i));
const sum = (p: Props) => items(p).reduce((t, i) => t + ((i.price as number | undefined) ?? 0) * ((i.quantity as number | undefined) ?? 1), 0) || undefined;

const checkout = (p: Props & { value_minor?: number; subtotal_minor?: number; coupon?: string }) => drop({ currency: p.currency, value: dec(p.subtotal_minor ?? p.value_minor, p.currency), coupon: p.coupon, items: items(p) });

/** Core event name -> a function from its properties to GA4 parameters. A name that is not here has no GA4 equivalent. */
const MAP: Record<string, [string, (p: Props) => Record<string, unknown>]> = {
  product_viewed: ["view_item", (p) => drop({ currency: p.currency, value: sum(p), items: items(p) })],
  product_list_viewed: ["view_item_list", (p) => drop({ item_list_id: p.list_id, item_list_name: p.list_name, items: items(p) })],
  product_list_item_selected: ["select_item", (p) => drop({ item_list_id: p.list_id, item_list_name: p.list_name, items: items(p) })],
  promotion_viewed: ["view_promotion", (p) => drop({ creative_name: p.creative, creative_slot: p.slot, promotion_id: p.promotion_id, promotion_name: p.promotion_name })],
  promotion_selected: ["select_promotion", (p) => drop({ creative_name: p.creative, creative_slot: p.slot, promotion_id: p.promotion_id, promotion_name: p.promotion_name })],
  search_submitted: ["search", (p) => drop({ search_term: p.query })],
  product_added: ["add_to_cart", (p) => drop({ currency: p.currency, value: sum(p), items: items(p) })],
  product_removed: ["remove_from_cart", (p) => drop({ currency: p.currency, value: sum(p), items: items(p) })],
  product_added_to_wishlist: ["add_to_wishlist", (p) => drop({ currency: p.currency, value: sum(p), items: items(p) })],
  cart_viewed: ["view_cart", (p) => drop({ currency: p.currency, value: dec(p.value_minor, p.currency), items: items(p) })],
  checkout_started: ["begin_checkout", checkout],
  checkout_shipping_info_submitted: ["add_shipping_info", (p) => ({ ...checkout(p), ...drop({ shipping_tier: p.shipping_method }) })],
  payment_info_submitted: ["add_payment_info", (p) => ({ ...checkout(p), ...drop({ payment_type: p.payment_type }) })],
  purchase_observed: ["purchase", (p) => ({ ...checkout(p), ...drop({ transaction_id: p.order_id, tax: dec(p.tax_minor, p.currency), shipping: dec(p.shipping_minor, p.currency) }) })],
  refund_issued: ["refund", (p) => drop({ currency: p.currency, transaction_id: p.order_id, value: dec(p.value_minor, p.currency), items: items(p) })],
  user_signed_up: ["sign_up", (p) => drop({ method: p.method })],
  user_logged_in: ["login", (p) => drop({ method: p.method })],
  lead_submitted: ["generate_lead", (p) => drop({ currency: p.currency, value: dec(p.value_minor, p.currency) })],
  form_submitted: ["form_submit", (p) => drop({ form_id: p.form_id, form_name: p.form_name })],
  video_started: ["video_start", (p) => drop({ video_title: p.title, video_provider: p.provider })],
  video_progress: ["video_progress", (p) => drop({ video_title: p.title, video_provider: p.provider, video_percent: p.percent })],
  video_completed: ["video_complete", (p) => drop({ video_title: p.title, video_provider: p.provider })],
  file_downloaded: ["file_download", (p) => drop({ file_name: p.file_name, file_extension: p.file_extension, link_url: p.url })],
};

/** The GA4 event for a core event, or null when GA4 has none (consent, identify, alias, group, checkout contact and address steps, coupons, custom events). */
export function toGa4(event: ArchwayEvent): Ga4Event | null {
  if (event.type === "page") return { event: "page_view", params: drop({ page_path: event.context.page_path, page_title: event.context.page_title }) };
  const hit = event.type === "track" && Object.hasOwn(MAP, event.event_name) ? MAP[event.event_name] : undefined;
  return hit ? { event: hit[0], params: hit[1](event.properties as Props) } : null;
}

type DataLayer = { push(...args: unknown[]): unknown } & unknown[];

function isFromLayer(event: ArchwayEvent, layer: object): boolean {
  return getEventOrigin(event) === layer;
}

function pushGa4Event(event: ArchwayEvent, dataLayer: { push(...args: unknown[]): unknown }): void {
  if (isFromLayer(event, dataLayer)) return;
  const g = toGa4(event);
  if (!g) return;
  if ("items" in g.params) {
    dataLayer.push({ ecommerce: null, _archway_origin: true });
    dataLayer.push({ event: g.event, event_id: event.event_id, _archway_origin: true, ecommerce: g.params });
  } else {
    dataLayer.push({ event: g.event, event_id: event.event_id, _archway_origin: true, ...g.params });
  }
}

/**
 * Pushes every core event that has a GA4 name to `dataLayer` the way Google's GTM guide does: `{ ecommerce: null, _archway_origin: true }` first (to clear the last one), then
 * `{ event, event_id, _archway_origin: true, ecommerce: {...} }` for ecommerce events, or `{ event, event_id, _archway_origin: true, ...params }` for the others.
 * Skips echoing events that originated from the same `dataLayer` via `createDataLayerSource()`.
 * Returns the unsubscribe function.
 */
export function ga4DataLayer(pixel: { subscribe(name: string, l: (e: ArchwayEvent) => void): () => void }, dataLayer: { push(...args: unknown[]): unknown } = ((globalThis as { dataLayer?: DataLayer }).dataLayer ??= [] as unknown as DataLayer)): () => void {
  return pixel.subscribe("all_events", (e) => {
    pushGa4Event(e, dataLayer);
  });
}

/** Outbound GA4 dataLayer destination wrapped as a 5-phase PixelPlugin with loop-prevention marker, same-layer echo suppression, and event_id dedup. */
export function ga4Plugin(dataLayer: { push(...args: unknown[]): unknown } = ((globalThis as { dataLayer?: DataLayer }).dataLayer ??= [] as unknown as DataLayer)): PixelPlugin {
  let loaded = true;
  return {
    name: "archway-ga4-datalayer",
    type: "destination",
    requiredConsent: "analytics",
    isLoaded: () => loaded,
    load() { loaded = true; },
    unload() { loaded = false; },
    handle(ctx) {
      pushGa4Event(ctx.event, dataLayer);
    },
  };
}

function ga4ItemToProduct(item: Record<string, unknown>, currency: string | undefined): Product | null {
  const id = typeof item.item_id === "string" && item.item_id ? item.item_id : typeof item.item_name === "string" && item.item_name ? item.item_name : null;
  if (!id) return null;
  const price = typeof item.price === "number" && Number.isFinite(item.price) && currency ? Math.max(0, toMinor(item.price, currency)) : undefined;
  return drop({
    product_id: id,
    sku: typeof item.item_id === "string" ? item.item_id : undefined,
    name: typeof item.item_name === "string" ? item.item_name : undefined,
    brand: typeof item.item_brand === "string" ? item.item_brand : undefined,
    category: typeof item.item_category === "string" ? item.item_category : undefined,
    variant: typeof item.item_variant === "string" ? item.item_variant : undefined,
    price_minor: price,
    quantity: typeof item.quantity === "number" && Number.isInteger(item.quantity) && item.quantity > 0 ? item.quantity : undefined,
  }) as Product;
}

/**
 * Inbound GTM / GA4 `dataLayer` source: wraps `dataLayer.push` to normalize legacy GA4 ecommerce pushes into `pixel.track()`,
 * ignoring Archway-originated pushes (`_archway_origin: true`), GTM lifecycle pushes (`gtm.*`), and `eventModel` duplicates.
 */
export function createDataLayerSource(
  pixel: Pick<Pixel, "track">,
  dataLayer: { push(...args: unknown[]): number } = ((globalThis as { dataLayer?: unknown[] }).dataLayer ??= []) as { push(...args: unknown[]): number },
): () => void {
  const ownPushDescriptor = Object.getOwnPropertyDescriptor(dataLayer, "push");
  const originalPushFn = dataLayer.push;
  let active = true;

  const trackInbound: Pixel["track"] = ((name: Parameters<Pixel["track"]>[0], props: Parameters<Pixel["track"]>[1]) => {
    const id = globalThis.crypto.randomUUID();
    pushActiveOrigin(dataLayer, id);
    try {
      const ev = pixel.track(name, props as never, { id });
      if (ev && typeof ev === "object") setEventOrigin(ev, dataLayer);
      return ev;
    } finally {
      popActiveOrigin(id);
    }
  }) as Pixel["track"];

  const ingestOne = (entry: unknown) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return;
    const rec = entry as Record<string, unknown>;
    if (rec._archway_origin === true || "eventModel" in rec) return;
    const ev = typeof rec.event === "string" ? rec.event : "";
    if (!ev || ev.startsWith("gtm.")) return;
    const ecom = rec.ecommerce && typeof rec.ecommerce === "object" && !Array.isArray(rec.ecommerce) ? (rec.ecommerce as Record<string, unknown>) : rec;
    const currency = typeof ecom.currency === "string" && /^[A-Z]{3}$/.test(ecom.currency) ? ecom.currency : "USD";
    const rawItems = Array.isArray(ecom.items) ? ecom.items : [];
    const products = rawItems
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object" && !Array.isArray(x)))
      .map((x) => ga4ItemToProduct(x, currency))
      .filter((x): x is Product => x !== null);
    const hasValue = typeof ecom.value === "number" && Number.isFinite(ecom.value);
    const hasItemPrices = products.some((product) => typeof product.price_minor === "number");
    const itemsTotalMinor = products.reduce(
      (total, product) => total + (typeof product.price_minor === "number" ? product.price_minor * (product.quantity ?? 1) : 0),
      0,
    );
    const valueMinor = hasValue ? Math.max(0, toMinor(ecom.value as number, currency)) : hasItemPrices ? itemsTotalMinor : 0;

    switch (ev) {
      case "view_item":
        for (const product of products) trackInbound("product_viewed", { product, currency });
        break;
      case "add_to_cart":
        for (const product of products) trackInbound("product_added", { product, currency });
        break;
      case "remove_from_cart":
        for (const product of products) trackInbound("product_removed", { product, currency });
        break;
      case "view_cart":
        trackInbound("cart_viewed", { currency, value_minor: valueMinor, products });
        break;
      case "begin_checkout":
        trackInbound("checkout_started", { currency, value_minor: valueMinor, products });
        break;
      case "purchase": {
        const orderId = typeof ecom.transaction_id === "string" && ecom.transaction_id ? ecom.transaction_id : undefined;
        if (orderId) {
          const taxMinor = typeof ecom.tax === "number" && Number.isFinite(ecom.tax) ? Math.max(0, toMinor(ecom.tax, currency)) : undefined;
          const shippingMinor = typeof ecom.shipping === "number" && Number.isFinite(ecom.shipping) ? Math.max(0, toMinor(ecom.shipping, currency)) : undefined;
          trackInbound("purchase_observed", {
            conversion_key: `order:${orderId}`,
            order_id: orderId,
            currency,
            value_minor: valueMinor + (taxMinor ?? 0) + (shippingMinor ?? 0),
            ...(hasValue || hasItemPrices ? { subtotal_minor: valueMinor } : {}),
            ...(taxMinor !== undefined ? { tax_minor: taxMinor } : {}),
            ...(shippingMinor !== undefined ? { shipping_minor: shippingMinor } : {}),
            products,
          });
        }
        break;
      }
      case "search":
        if (typeof rec.search_term === "string") trackInbound("search_submitted", { query: rec.search_term });
        break;
      case "sign_up":
        trackInbound("user_signed_up", typeof rec.method === "string" ? { method: rec.method } : {});
        break;
      case "login":
        trackInbound("user_logged_in", typeof rec.method === "string" ? { method: rec.method } : {});
        break;
      case "generate_lead":
        trackInbound("lead_submitted", typeof rec.value === "number" && Number.isFinite(rec.value) ? { currency, value_minor: valueMinor } : {});
        break;
      default:
        break;
    }
  };

  const wrappedPush = (...args: unknown[]): number => {
    const len = originalPushFn.apply(dataLayer, args);
    if (active) {
      for (const arg of args) ingestOne(arg);
    }
    return len;
  };

  if (ownPushDescriptor) {
    dataLayer.push = wrappedPush;
  } else {
    Object.defineProperty(dataLayer, "push", { value: wrappedPush, writable: true, configurable: true, enumerable: false });
  }

  return () => {
    if (!active) return;
    active = false;
    if (dataLayer.push === wrappedPush) {
      if (ownPushDescriptor) Object.defineProperty(dataLayer, "push", ownPushDescriptor);
      else delete (dataLayer as { push?: unknown }).push;
    }
  };
}
