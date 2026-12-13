// Payloads shaped as Hydrogen 2026-10's types (node_modules/@shopify/hydrogen/dist/core/analytics/types.d.mts): money is a decimal string, a cart line's price
// has an optional currency, and a product event carries `products[]`.
import type { PayloadFor } from "@shopify/hydrogen";
import type { BusCart, BusCartLine, BusProduct } from "../../src/hydrogen/index.ts";

// Declared against Hydrogen's own payload type, then checked against ours: a fixture both accept is a real-shaped one.
export const product = {
  id: "gid://shopify/Product/1", title: "Hat", price: { amount: "19.99", currencyCode: "USD" }, vendor: "Acme", variantId: "gid://shopify/ProductVariant/100", variantTitle: "Blue", quantity: 1, sku: "SKU-HAT", productType: "Headwear",
} satisfies PayloadFor<"product_viewed">["products"][number] satisfies BusProduct;
export const line = (id: string, quantity: number, over: Partial<BusCartLine["merchandise"]> = {}): BusCartLine => ({
  id, quantity,
  merchandise: { id: "gid://shopify/ProductVariant/100", title: "Blue", price: { amount: "19.99", currencyCode: "USD" }, sku: "SKU-HAT", product: { id: "gid://shopify/Product/1", title: "Hat", vendor: "Acme", productType: "Headwear", handle: "hat" }, ...over },
});
export const cartOf = (lines: BusCartLine[], updatedAt = "2026-12-06T10:00:00.000Z", amount?: string): BusCart => ({
  id: "gid://shopify/Cart/c1", updatedAt, cost: { totalAmount: { currencyCode: "USD", ...(amount ? { amount } : {}) }, subtotalAmount: { currencyCode: "USD" } }, lines: { nodes: lines },
});
