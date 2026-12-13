import { describe, expect, it } from "vitest";
import { EVENT_PROPERTIES } from "../src/spec/schema.ts";
import { REGISTRY, SHOPIFY_NAME_OF_CORE, STANDARD_EVENT_NAMES } from "../src/shopify/registry.ts";
import type { StandardEventName } from "../src/shopify/types.ts";
import { data } from "./support/shopify-data.ts";
import { checkout, hat, hatLine, PII } from "./support/shopify-fixtures.ts";

const entry = (n: StandardEventName) => REGISTRY[n] as unknown as { core: string; toCore(d: unknown, c: object): Record<string, unknown> | null; fromCore(p: Record<string, unknown>, c: object): unknown };
const NOT_CORE_FAMILY = ["page_viewed", "alert_displayed", "ui_extension_errored"];

describe("registry: Shopify -> core", () => {
  it("has a row for every one of the 15 standard events", () => {
    expect(STANDARD_EVENT_NAMES).toHaveLength(15);
    expect(Object.keys(data).sort()).toEqual([...STANDARD_EVENT_NAMES].sort());
  });

  it.each(STANDARD_EVENT_NAMES.filter((n) => !NOT_CORE_FAMILY.includes(n)))("%s becomes core properties that satisfy the spec", (name) => {
    const e = entry(name);
    const props = e.toCore(data[name], {});
    expect(props).not.toBeNull();
    const schema = EVENT_PROPERTIES[e.core as keyof typeof EVENT_PROPERTIES];
    expect(schema, e.core).toBeDefined();
    expect(() => schema.parse(props)).not.toThrow();
  });

  it("maps names as the spec does", () => {
    expect(Object.fromEntries(STANDARD_EVENT_NAMES.map((n) => [n, REGISTRY[n].core]))).toEqual({
      page_viewed: "page_view", product_viewed: "product_viewed", collection_viewed: "product_list_viewed", search_submitted: "search_submitted", product_added_to_cart: "product_added",
      product_removed_from_cart: "product_removed", cart_viewed: "cart_viewed", checkout_started: "checkout_started", checkout_contact_info_submitted: "checkout_contact_info_submitted",
      checkout_address_info_submitted: "checkout_address_info_submitted", checkout_shipping_info_submitted: "checkout_shipping_info_submitted", payment_info_submitted: "payment_info_submitted",
      checkout_completed: "purchase_observed", alert_displayed: "alert_displayed", ui_extension_errored: "ui_extension_errored",
    });
    expect(SHOPIFY_NAME_OF_CORE.purchase_observed).toBe("checkout_completed");
    expect(SHOPIFY_NAME_OF_CORE.page_view).toBe("page_viewed");
  });

  it("converts decimals to minor units, and a Hydrogen-style string amount the same way", () => {
    const props = entry("product_added_to_cart").toCore({ cartLine: { ...hatLine, merchandise: { ...hat, price: { amount: "19.99", currencyCode: "USD" } } } }, {});
    expect(props).toMatchObject({ currency: "USD", product: { price_minor: 1999, quantity: 2, product_id: "gid://shopify/Product/1", variant_id: "gid://shopify/ProductVariant/100", sku: "SKU-HAT", name: "Hat", brand: "Acme", category: "Headwear", variant: "Blue" } });
    const jpy = entry("product_viewed").toCore({ productVariant: { ...hat, price: { amount: 1500, currencyCode: "JPY" } } }, {}) as { product: { price_minor: number } };
    expect(jpy.product.price_minor).toBe(1500);
    const kwd = entry("product_viewed").toCore({ productVariant: { ...hat, price: { amount: "1.234", currencyCode: "KWD" } } }, {}) as { product: { price_minor: number } };
    expect(kwd.product.price_minor).toBe(1234);
  });

  it("collection_viewed is a product list of type collection, with positions", () => {
    expect(entry("collection_viewed").toCore(data.collection_viewed, {})).toMatchObject({ list_id: "gid://shopify/Collection/7", list_name: "Hats", list_type: "collection", currency: "USD", products: [{ position: 0 }, { position: 1 }] });
  });

  it("checkout events carry the amounts, the coupon and the shipping, and none of the personal data", () => {
    const props = entry("checkout_started").toCore({ checkout }, {})!;
    expect(props).toMatchObject({ checkout_id: "tok-123", currency: "USD", value_minor: 4978, subtotal_minor: 4498, shipping_minor: 450, tax_minor: 480, discount_minor: 450, coupon: "WELCOME10", shipping_method: "Standard" });
    expect((props.products as unknown[]).length).toBe(2);
    const text = JSON.stringify(props);
    for (const p of PII) expect(text).not.toContain(p);
  });

  it("checkout_completed sets the conversion key and order id", () => {
    expect(entry("checkout_completed").toCore(data.checkout_completed, {})).toMatchObject({ conversion_key: "order:5551234567", order_id: "5551234567", is_first_order: true, payment_type: "creditCard" });
  });

  it("returns null where Shopify's nullable fields leave no valid core event", () => {
    expect(entry("product_added_to_cart").toCore({ cartLine: null }, {})).toBeNull();
    expect(entry("product_removed_from_cart").toCore({ cartLine: null }, {})).toBeNull();
    expect(entry("cart_viewed").toCore({ cart: null }, {})).toBeNull();
    expect(entry("cart_viewed").toCore({ cart: null }, { currency: "EUR" })).toEqual({ currency: "EUR", value_minor: 0, products: [] });
    expect(entry("checkout_started").toCore({ checkout: { ...checkout, totalPrice: null, subtotalPrice: null } }, {})).toBeNull();
    expect(entry("checkout_started").toCore({ checkout: { ...checkout, currencyCode: null, totalPrice: null, subtotalPrice: { amount: 3, currencyCode: "USD" } } }, {})).toMatchObject({ currency: "USD", value_minor: 300 });
    expect(entry("checkout_completed").toCore({ checkout }, {})).toBeNull(); // no order id yet
    expect(entry("product_viewed").toCore({ productVariant: { ...hat, id: null, product: { ...hat.product, id: null } } }, {})).toBeNull();
  });
});

describe("registry: core -> Shopify", () => {
  it.each(STANDARD_EVENT_NAMES.filter((n) => n !== "page_viewed"))("%s survives a round trip (the personal data of a checkout is the one thing that does not)", (name) => {
    const e = entry(name);
    const back = e.fromCore(e.toCore(data[name], {})!, {}) as Record<string, unknown>;
    if (name.startsWith("checkout") || name === "payment_info_submitted") {
      const co = (back as { checkout: typeof checkout }).checkout;
      const orig = (data[name] as { checkout: typeof checkout }).checkout;
      expect(co).toMatchObject({ currencyCode: "USD", token: "tok-123", email: null, phone: null, shippingAddress: null, billingAddress: null, totalPrice: orig.totalPrice, subtotalPrice: orig.subtotalPrice, totalTax: orig.totalTax, shippingLine: orig.shippingLine, discountsAmount: orig.discountsAmount });
      expect(co.lineItems.map((l) => [l.quantity, l.variant?.product.id, l.variant?.price])).toEqual(orig.lineItems.map((l) => [l.quantity, l.variant?.product.id, l.variant?.price]));
      expect(co.discountApplications[0]).toMatchObject({ title: "WELCOME10", type: "DISCOUNT_CODE" });
      if (name === "checkout_completed") expect(co.order).toEqual({ id: "5551234567", customer: { id: null, isFirstOrder: true } });
    } else {
      expect(back).toEqual(data[name]);
    }
  });

  it("a product list that is not a collection is not collection_viewed", () => {
    expect(entry("collection_viewed").fromCore({ list_type: "recommendation", products: [] }, {})).toBeNull();
  });

  it("uses the currency of the event, then the context's, for a price", () => {
    const v = (entry("product_viewed").fromCore({ product: { product_id: "p", price_minor: 1999 } }, { currency: "EUR" }) as { productVariant: { price: unknown } }).productVariant.price;
    expect(v).toEqual({ amount: 19.99, currencyCode: "EUR" });
  });
});
