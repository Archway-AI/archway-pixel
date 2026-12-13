// Hydrogen 2026-10's analytics bus (`window.Shopify.analytics`), described structurally and just wide enough to read. These are local on purpose: importing
// `@shopify/hydrogen` here would leak it into the published .d.ts, and it is an optional peer. test/hydrogen-types.test.ts proves that the objects built
// from these types are assignable to Hydrogen's own `StorefrontAnalytics` and `StorefrontAnalyticsDestination` (docs/compat.md section 5a).
export type BusEventName = "page_viewed" | "product_viewed" | "collection_viewed" | "cart_viewed" | "search_viewed" | "cart_updated" | "product_added_to_cart" | "product_removed_from_cart";

/** Hydrogen's `MoneyV2`: a decimal string. The currency is optional on cart lines. */
export type BusMoney = { amount: string; currencyCode?: string };
export type BusProduct = {
  id: string; title: string; price: BusMoney; vendor: string; variantId: string; variantTitle: string; quantity: number; sku?: string | null; productType?: string; [key: string]: unknown;
};
export type BusCartLine = {
  id: string; quantity: number;
  merchandise: { id: string; title: string; price: BusMoney; sku?: string | null; product: { id: string; title: string; vendor: string; productType?: string; handle?: string } };
};
export type BusCart = {
  id: string; updatedAt: string;
  cost?: { subtotalAmount?: { currencyCode?: string; amount?: string }; totalAmount?: { currencyCode?: string; amount?: string } };
  lines: { nodes?: BusCartLine[]; edges?: Array<{ node: BusCartLine }> };
  [key: string]: unknown;
};
export type BusShop = { channel: "hydrogen"; shopId: string; storefrontId: string } | { channel: "headless"; shopId: string; storefrontId?: never };
type Base = { shop?: BusShop | null; customData?: Record<string, unknown>; url?: string };
type CartChange = Base & { cart: BusCart | null; prevCart: BusCart | null; eventTimestamp?: unknown; [key: string]: unknown };
type LineChange = CartChange & { prevLine?: BusCartLine; currentLine?: BusCartLine };

/** The payload of each bus event. Hydrogen reuses Web Pixels names with its own shapes: `product_viewed` carries `products[]`, not `productVariant`. */
export type BusPayloads = {
  page_viewed: Base;
  product_viewed: Base & { products: Array<BusProduct> };
  collection_viewed: Base & { collection: { id: string; handle: string } };
  cart_viewed: Base & { cart: BusCart | null };
  search_viewed: Base & { searchTerm: string; searchResults?: unknown };
  cart_updated: CartChange;
  product_added_to_cart: LineChange;
  product_removed_from_cart: LineChange;
};

export type BusConfig = { shop: BusShop | null; consent: { mode?: "no-banner" | "default-banner" | "custom-banner" }; customData?: Record<string, unknown> };
export type BusTrackingValues = { uniqueToken: string; visitToken: string };
export type BusEventContext = { getTrackingValues: () => BusTrackingValues };
// Methods (not function-typed properties), so TypeScript checks their parameters both ways: Hydrogen's payload types and these are each a little wider than the other.
export type BusSetupContext = {
  subscribe<E extends BusEventName>(event: E, callback: (payload: BusPayloads[E], context: BusEventContext) => void): () => void;
  getConfig(): BusConfig;
};
export type BusDestination = { name: string; setup(context: BusSetupContext): void | (() => void) | Promise<void | (() => void)> };
export type HydrogenBus = {
  publish<E extends BusEventName>(event: E, payload?: BusPayloads[E]): void;
  addDestination(destination: BusDestination): () => void;
  getConfig(): BusConfig;
};
