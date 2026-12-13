// The translation table between Shopify's customer events and the core spec: data, not branching. One entry per Shopify standard event, keyed by its name.
// `toCore` returns the core properties, or null when this payload cannot become a valid core event (a null cart line, a checkout with no price).
// `fromCore` returns the Shopify `data`, or null when the core event is not this Shopify event (a product list that is not a collection).
// Money: Shopify decimals <-> core integer minor units (src/money.ts). Personal data (email, phone, names, addresses) is never copied to the core.
// The rows are listed in docs/mapping.md with their docs/compat.md section.
import { toDecimal, toMinor } from "../money.ts";
import type { EventProperties, Product as CoreProduct } from "../spec/types.ts";
import type { Checkout, CheckoutLineItem, MoneyV2, ProductVariant, StandardEventDataMap, StandardEventName } from "./types.ts";

export type TranslateContext = { currency?: string };
type Props = Record<string, unknown>;
export type RegistryEntry<D> = {
  /** The core event name. `page_view` is the page verb; every other name is a `track` event. */
  core: string;
  toCore(data: D, ctx: TranslateContext): Props | null;
  fromCore(props: Props, ctx: TranslateContext): D | null;
};

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v != null)) as T;
const num = (v: unknown): number | undefined => (v == null || v === "" || Number.isNaN(Number(v)) ? undefined : Number(v));
/** MoneyV2 -> minor units, in the money's own currency. */
const minor = (m: MoneyV2 | null | undefined): number | undefined => { const n = num(m?.amount); return n === undefined || !m ? undefined : Math.max(0, toMinor(n, m.currencyCode)); };
const money = (minorUnits: number | undefined, currency: string | undefined): MoneyV2 => ({ amount: toDecimal(minorUnits ?? 0, currency ?? ""), currencyCode: currency ?? "" });
const moneyOrNull = (minorUnits: number | undefined, currency: string | undefined): MoneyV2 | null => (minorUnits === undefined ? null : money(minorUnits, currency));
const qty = (q: unknown): number | undefined => (typeof q === "number" && Number.isInteger(q) && q > 0 ? q : undefined);
const first = <T>(...v: (T | null | undefined)[]): T | undefined => v.find((x) => x != null) ?? undefined;
const list = <T, R>(a: T[] | undefined, f: (x: T, i: number) => R | undefined): R[] => (a ?? []).flatMap((x, i) => { const r = f(x, i); return r === undefined ? [] : [r]; });

/** A Shopify variant (with the product it belongs to) as a core product. Without any id there is no product to name, so there is none. */
const toProduct = (v: ProductVariant | null | undefined, quantity?: number, position?: number): CoreProduct | undefined => {
  const id = first(v?.product?.id, v?.id);
  if (!v || !id) return undefined;
  return clean({
    product_id: id, variant_id: v.id ?? undefined, sku: v.sku, name: v.product.title, brand: v.product.vendor || undefined, category: v.product.type || undefined, variant: v.title ?? undefined,
    price_minor: minor(v.price), quantity: qty(quantity), url: v.product.url ?? undefined, image_url: v.image?.src ?? undefined, position,
  });
};
const toVariant = (p: CoreProduct, currency: string | undefined): ProductVariant => ({
  id: p.variant_id ?? null, image: p.image_url ? { src: p.image_url } : null, price: money(p.price_minor, currency), sku: p.sku ?? null, title: p.variant ?? null, untranslatedTitle: p.variant ?? null,
  product: { id: p.product_id, title: p.name ?? "", type: p.category ?? null, untranslatedTitle: p.name ?? null, url: p.url ?? null, vendor: p.brand ?? "" },
});
const cur = (props: Props, ctx: TranslateContext): string | undefined => (props.currency as string | undefined) ?? ctx.currency;
const productsOf = (props: Props): CoreProduct[] => (props.products as CoreProduct[] | undefined) ?? [];
const lineOf = (p: CoreProduct, currency: string | undefined) => ({ cost: { totalAmount: money((p.price_minor ?? 0) * (p.quantity ?? 1), currency) }, merchandise: toVariant(p, currency), quantity: p.quantity ?? 1 });

const cartLine = (kind: "product_added" | "product_removed"): RegistryEntry<StandardEventDataMap["product_added_to_cart"]> => ({
  core: kind,
  toCore: ({ cartLine: l }) => {
    const product = l && toProduct(l.merchandise, l.quantity);
    return product ? clean({ product, currency: l.merchandise.price.currencyCode }) : null;
  },
  fromCore: (p, c) => ({ cartLine: lineOf(p.product as CoreProduct, cur(p, c)) }),
});

type CoreCheckout = EventProperties["checkout_started"];
const checkoutToCore = (co: Checkout | null | undefined): CoreCheckout | null => {
  const total = co?.totalPrice ?? co?.subtotalPrice;
  const currency = first(co?.currencyCode, total?.currencyCode);
  if (!co || !total || !currency) return null;
  const code = co.discountApplications?.find((d) => d.type === "DISCOUNT_CODE")?.title;
  return clean({
    checkout_id: co.token ?? undefined, currency, value_minor: minor(total) ?? 0, subtotal_minor: minor(co.subtotalPrice), shipping_minor: minor(co.shippingLine?.price), tax_minor: minor(co.totalTax),
    discount_minor: minor(co.discountsAmount), coupon: code, shipping_method: co.delivery?.selectedDeliveryOptions?.[0]?.title ?? undefined, payment_type: co.transactions?.[0]?.paymentMethod?.type,
    products: list(co.lineItems, (li) => toProduct(li.variant, li.quantity) ?? (li.id ? clean({ product_id: li.id, name: li.title ?? undefined, quantity: qty(li.quantity) }) : undefined)),
  });
};
const checkoutFromCore = (p: Props): { checkout: Checkout } => {
  const c = p as CoreCheckout & { order_id?: string; is_first_order?: boolean };
  const m = (v: number | undefined) => moneyOrNull(v, c.currency);
  const lineItems: CheckoutLineItem[] = c.products.map((x) => ({
    discountAllocations: [], finalLinePrice: money((x.price_minor ?? 0) * (x.quantity ?? 1), c.currency), id: null, lineComponents: [], properties: [], quantity: x.quantity ?? 1,
    sellingPlanAllocation: null, title: x.name ?? null, variant: toVariant(x, c.currency),
  }));
  return { checkout: {
    attributes: [], billingAddress: null, buyerAcceptsEmailMarketing: false, buyerAcceptsSmsMarketing: false, currencyCode: c.currency, delivery: null,
    discountApplications: c.coupon ? [{ allocationMethod: "ACROSS", targetSelection: "ALL", targetType: "LINE_ITEM", title: c.coupon, type: "DISCOUNT_CODE", value: money(c.discount_minor, c.currency) }] : [],
    discountsAmount: m(c.discount_minor), email: null, lineItems, localization: { country: { isoCode: null }, language: { isoCode: "" }, market: { handle: null, id: null } },
    order: c.order_id ? { id: c.order_id, customer: c.is_first_order === undefined ? null : { id: null, isFirstOrder: c.is_first_order } } : null,
    phone: null, shippingAddress: null, shippingLine: c.shipping_minor === undefined ? null : { price: money(c.shipping_minor, c.currency) }, smsMarketingPhone: null, subtotalPrice: m(c.subtotal_minor),
    token: c.checkout_id ?? null, totalPrice: money(c.value_minor, c.currency), totalTax: money(c.tax_minor, c.currency),
    transactions: c.payment_type ? [{ amount: money(c.value_minor, c.currency), gateway: "", paymentMethod: { name: c.payment_type, type: c.payment_type } }] : [],
  } };
};
const checkout = (core: string): RegistryEntry<StandardEventDataMap["checkout_started"]> => ({ core, toCore: ({ checkout: c }) => checkoutToCore(c), fromCore: checkoutFromCore });

/** Shopify event name -> its translation. */
export const REGISTRY: { [N in StandardEventName]: RegistryEntry<StandardEventDataMap[N]> } = {
  page_viewed: { core: "page_view", toCore: () => ({}), fromCore: () => ({}) },
  product_viewed: {
    core: "product_viewed",
    toCore: ({ productVariant: v }) => { const product = toProduct(v); return product ? clean({ product, currency: v.price.currencyCode }) : null; },
    fromCore: (p, c) => ({ productVariant: toVariant(p.product as CoreProduct, cur(p, c)) }),
  },
  collection_viewed: {
    core: "product_list_viewed",
    toCore: ({ collection: c }) => clean({ list_id: c.id, list_name: c.title, list_type: "collection", currency: c.productVariants[0]?.price.currencyCode, products: list(c.productVariants, (v, i) => toProduct(v, undefined, i)) }),
    fromCore: (p, c) => (p.list_type !== "collection" ? null : { collection: { id: (p.list_id as string | undefined) ?? "", title: (p.list_name as string | undefined) ?? "", productVariants: productsOf(p).map((x) => toVariant(x, cur(p, c))) } }),
  },
  search_submitted: {
    core: "search_submitted",
    toCore: ({ searchResult: r }) => clean({ query: r.query, currency: r.productVariants[0]?.price.currencyCode, products: list(r.productVariants, (v, i) => toProduct(v, undefined, i)) }),
    fromCore: (p, c) => ({ searchResult: { query: p.query as string, productVariants: productsOf(p).map((x) => toVariant(x, cur(p, c))) } }),
  },
  product_added_to_cart: cartLine("product_added"),
  product_removed_from_cart: cartLine("product_removed"),
  cart_viewed: {
    core: "cart_viewed",
    toCore: ({ cart }, ctx) => {
      const currency = first(cart?.cost?.totalAmount?.currencyCode, ctx.currency);
      return !currency ? null : clean({ cart_id: cart?.id ?? undefined, currency, value_minor: minor(cart?.cost?.totalAmount) ?? 0, products: list(cart?.lines, (l) => toProduct(l.merchandise, l.quantity)) });
    },
    fromCore: (p, c) => {
      const currency = cur(p, c);
      const lines = productsOf(p).map((x) => lineOf(x, currency));
      return { cart: { attributes: [], cost: { totalAmount: money(p.value_minor as number, currency) }, id: (p.cart_id as string | undefined) ?? null, lines, totalQuantity: lines.reduce((t, l) => t + l.quantity, 0) } };
    },
  },
  checkout_started: checkout("checkout_started"),
  checkout_contact_info_submitted: checkout("checkout_contact_info_submitted"),
  checkout_address_info_submitted: checkout("checkout_address_info_submitted"),
  checkout_shipping_info_submitted: checkout("checkout_shipping_info_submitted"),
  payment_info_submitted: checkout("payment_info_submitted"),
  checkout_completed: {
    core: "purchase_observed",
    toCore: ({ checkout: co }) => {
      const base = checkoutToCore(co);
      const orderId = co.order?.id;
      return base && orderId ? clean({ ...base, conversion_key: `order:${orderId}`, order_id: orderId, is_first_order: co.order?.customer?.isFirstOrder ?? undefined }) : null;
    },
    fromCore: checkoutFromCore,
  },
  // No core equivalent: they travel as custom core events with the same name, and the data is the event's properties.
  alert_displayed: { core: "alert_displayed", toCore: (d) => ({ ...d }), fromCore: (p) => p as StandardEventDataMap["alert_displayed"] },
  ui_extension_errored: { core: "ui_extension_errored", toCore: (d) => ({ ...d }), fromCore: (p) => p as StandardEventDataMap["ui_extension_errored"] },
};

export const STANDARD_EVENT_NAMES = Object.keys(REGISTRY) as StandardEventName[];
export const isStandardEvent = (name: string): name is StandardEventName => Object.hasOwn(REGISTRY, name);
/** Core event name -> the Shopify standard event it becomes (the page verb is `page_view`). Core names not in this table become custom Shopify events. */
export const SHOPIFY_NAME_OF_CORE: Record<string, StandardEventName> = Object.fromEntries(STANDARD_EVENT_NAMES.map((n) => [REGISTRY[n].core, n]));

/** Shopify decimal -> minor units (exported for the encoder and the Hydrogen layer). */
export { minor as moneyToMinor };
