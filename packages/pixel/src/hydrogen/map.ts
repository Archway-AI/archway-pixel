// How a Hydrogen bus event becomes a core event: one row per bus event, each a function from the Hydrogen payload to calls on the pixel's verbs.
// Hydrogen sends money as decimal strings with an optional currency: an amount with no currency becomes no `*_minor` (it cannot be converted). Cart lines become
// product events with the quantity DELTA between the previous and the current line. The rows are listed in docs/mapping.md.
import { toMinor } from "../money.ts";
import type { Pixel } from "../pixel.ts";
import type { Product } from "../spec/types.ts";
import type { BusCart, BusCartLine, BusEventName, BusMoney, BusPayloads, BusProduct } from "./types.ts";

export type Verbs = Pick<Pixel, "track" | "custom" | "page">;
export type MapContext = { currency?: string };
const track = (v: Verbs) => v.track as (name: string, props: Record<string, unknown>, opts?: { occurredAt?: Date }) => unknown;

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== "")) as T;
const minor = (m: BusMoney | undefined, fallback?: string): number | undefined => {
  const currency = m?.currencyCode ?? fallback;
  const n = m?.amount === undefined || m.amount === "" ? NaN : Number(m.amount);
  return currency && Number.isFinite(n) ? Math.max(0, toMinor(n, currency)) : undefined;
};
const qty = (q: unknown): number | undefined => (typeof q === "number" && Number.isInteger(q) && q > 0 ? q : undefined);
const lines = (cart: BusCart | null | undefined): BusCartLine[] => cart?.lines.nodes ?? cart?.lines.edges?.map((e) => e.node) ?? [];
const cartCurrency = (cart: BusCart | null | undefined): string | undefined => cart?.cost?.totalAmount?.currencyCode ?? cart?.cost?.subtotalAmount?.currencyCode ?? lines(cart).find((l) => l.merchandise.price.currencyCode)?.merchandise.price.currencyCode;
/** The cart's total in minor units: the cost's amount when the cart has it, else the sum of its lines. */
const cartValue = (cart: BusCart | null | undefined, currency: string | undefined): number | undefined => {
  if (!cart) return 0;
  const stated = cart.cost?.totalAmount?.amount;
  if (stated !== undefined) return minor({ amount: stated }, currency);
  const prices = lines(cart).map((l) => { const m = minor(l.merchandise.price, currency); return m === undefined ? undefined : m * l.quantity; });
  return prices.every((p) => p !== undefined) ? prices.reduce<number>((t, p) => t + (p ?? 0), 0) : undefined;
};
const occurred = (p: { eventTimestamp?: unknown }) => (typeof p.eventTimestamp === "number" && p.eventTimestamp > 0 && p.eventTimestamp <= Date.now() ? { occurredAt: new Date(p.eventTimestamp) } : undefined);

const viewedProduct = (p: BusProduct, fallback?: string): Product => clean({
  product_id: p.id, variant_id: p.variantId, sku: p.sku, name: p.title, brand: p.vendor, category: p.productType, variant: p.variantTitle, price_minor: minor(p.price, fallback), quantity: qty(p.quantity),
});
const lineProduct = (l: BusCartLine, quantity: number | undefined, fallback?: string): Product => clean({
  product_id: l.merchandise.product.id, variant_id: l.merchandise.id, sku: l.merchandise.sku, name: l.merchandise.product.title, brand: l.merchandise.product.vendor, category: l.merchandise.product.productType,
  variant: l.merchandise.title, price_minor: minor(l.merchandise.price, fallback), quantity,
});

/** A line added or removed: the quantity is how many units changed, from the previous line to the current one. */
const lineChange = (name: "product_added" | "product_removed", sign: 1 | -1) => (v: Verbs, p: BusPayloads["product_added_to_cart"], ctx: MapContext) => {
  const delta = sign * ((p.currentLine?.quantity ?? 0) - (p.prevLine?.quantity ?? 0));
  const line = p.currentLine ?? p.prevLine;
  if (!line || !(delta > 0)) return;
  const currency = line.merchandise.price.currencyCode ?? cartCurrency(p.cart) ?? ctx.currency;
  track(v)(name, clean({ operation_id: `${p.cart?.id ?? "cart"}:${p.cart?.updatedAt ?? ""}:${line.id}`, cart_id: p.cart?.id, product: lineProduct(line, qty(delta), currency), currency }), occurred(p));
};

export const HYDROGEN: { [E in BusEventName]: (verbs: Verbs, payload: BusPayloads[E], ctx: MapContext) => void } = {
  page_viewed: (v) => { v.page(); },
  product_viewed: (v, p, ctx) => {
    for (const x of p.products) { const currency = x.price.currencyCode ?? ctx.currency; track(v)("product_viewed", clean({ product: viewedProduct(x, currency), currency })); }
  },
  collection_viewed: (v, p) => { track(v)("product_list_viewed", { list_id: p.collection.id, list_name: p.collection.handle, list_type: "collection", products: [] }); },
  cart_viewed: (v, p, ctx) => {
    const currency = cartCurrency(p.cart) ?? ctx.currency;
    const value = currency ? cartValue(p.cart, currency) : undefined;
    if (!currency || value === undefined) return; // the spec needs a currency and a total
    track(v)("cart_viewed", clean({ cart_id: p.cart?.id, currency, value_minor: value, products: lines(p.cart).map((l) => lineProduct(l, qty(l.quantity), currency)) }));
  },
  search_viewed: (v, p) => { if (p.searchTerm) track(v)("search_submitted", { query: p.searchTerm }); },
  // Hydrogen's own cart-change event has no core name: it travels as a custom event.
  cart_updated: (v, p, ctx) => {
    const currency = cartCurrency(p.cart) ?? ctx.currency;
    const sum = (c: BusCart | null) => lines(c).reduce((t, l) => t + l.quantity, 0);
    v.custom("cart_updated", clean({ cart_id: p.cart?.id, currency, value_minor: currency ? cartValue(p.cart, currency) : undefined, quantity: sum(p.cart), prev_quantity: p.prevCart ? sum(p.prevCart) : undefined }), occurred(p));
  },
  product_added_to_cart: lineChange("product_added", 1),
  product_removed_from_cart: lineChange("product_removed", -1),
};
export const BUS_EVENTS = Object.keys(HYDROGEN) as BusEventName[];
