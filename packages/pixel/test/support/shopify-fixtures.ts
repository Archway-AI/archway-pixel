// Shopify customer-event payloads, in the shapes of docs/compat.md section 1 (Web Pixels: MoneyV2.amount is a number).
import type { Cart, CartLine, Checkout, ProductVariant } from "../../src/shopify/types.ts";

export const hat: ProductVariant = {
  id: "gid://shopify/ProductVariant/100", image: { src: "https://cdn.example.com/hat.png" }, price: { amount: 19.99, currencyCode: "USD" },
  product: { id: "gid://shopify/Product/1", title: "Hat", type: "Headwear", untranslatedTitle: "Hat", url: "/products/hat", vendor: "Acme" }, sku: "SKU-HAT", title: "Blue", untranslatedTitle: "Blue",
};
export const scarf: ProductVariant = {
  id: "gid://shopify/ProductVariant/200", image: null, price: { amount: 5, currencyCode: "USD" },
  product: { id: "gid://shopify/Product/2", title: "Scarf", type: "Neckwear", untranslatedTitle: "Scarf", url: "/products/scarf", vendor: "Acme" }, sku: null, title: "Red", untranslatedTitle: "Red",
};
export const hatLine: CartLine = { cost: { totalAmount: { amount: 39.98, currencyCode: "USD" } }, merchandise: hat, quantity: 2 };
export const cart: Cart = { attributes: [], cost: { totalAmount: { amount: 44.98, currencyCode: "USD" } }, id: "gid://shopify/Cart/abc", lines: [hatLine, { cost: { totalAmount: { amount: 5, currencyCode: "USD" } }, merchandise: scarf, quantity: 1 }], totalQuantity: 3 };

const address = { address1: "1 Main St", address2: null, city: "Springfield", country: "United States", countryCode: "US", firstName: "Ada", lastName: "Lovelace", phone: "+15551234567", province: "Illinois", provinceCode: "IL", zip: "62701" };
const item = (v: ProductVariant, quantity: number, total: number) => ({
  discountAllocations: [], finalLinePrice: { amount: total, currencyCode: "USD" }, id: `li-${quantity}`, lineComponents: [], properties: [], quantity, sellingPlanAllocation: null, title: v.product.title, variant: v,
});
export const checkout: Checkout = {
  attributes: [], billingAddress: address, buyerAcceptsEmailMarketing: true, buyerAcceptsSmsMarketing: false, currencyCode: "USD",
  delivery: { selectedDeliveryOptions: [{ cost: { amount: 4.5, currencyCode: "USD" }, costAfterDiscounts: null, description: null, handle: "std", targetLineItems: [], title: "Standard", type: "shipping" }] },
  discountApplications: [{ allocationMethod: "ACROSS", targetSelection: "ALL", targetType: "LINE_ITEM", title: "WELCOME10", type: "DISCOUNT_CODE", value: { percentage: 10 } }],
  discountsAmount: { amount: 4.5, currencyCode: "USD" }, email: "ada@example.com", lineItems: [item(hat, 2, 39.98), item(scarf, 1, 5)],
  localization: { country: { isoCode: "US" }, language: { isoCode: "EN" }, market: { handle: "us", id: "gid://shopify/Market/1" } }, order: null, phone: "+15551234567",
  shippingAddress: address, shippingLine: { price: { amount: 4.5, currencyCode: "USD" } }, smsMarketingPhone: null, subtotalPrice: { amount: 44.98, currencyCode: "USD" }, token: "tok-123",
  totalPrice: { amount: 49.78, currencyCode: "USD" }, totalTax: { amount: 4.8, currencyCode: "USD" }, transactions: [],
};
export const completed: Checkout = {
  ...checkout, order: { customer: { id: "gid://shopify/Customer/9", isFirstOrder: true }, id: "5551234567" },
  transactions: [{ amount: { amount: 49.78, currencyCode: "USD" }, gateway: "bogus", paymentMethod: { name: "visa", type: "creditCard" } }],
};
export const PII = ["ada@example.com", "+15551234567", "Ada", "Lovelace", "1 Main St", "Springfield", "62701"];
