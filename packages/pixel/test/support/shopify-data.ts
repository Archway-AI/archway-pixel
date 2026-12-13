// One payload of each of the 15 standard events (docs/compat.md section 1).
import type { StandardEventDataMap, StandardEventName } from "../../src/shopify/types.ts";
import { cart, checkout, completed, hat, hatLine, scarf } from "./shopify-fixtures.ts";

export const data: { [N in StandardEventName]: StandardEventDataMap[N] } = {
  page_viewed: {},
  product_viewed: { productVariant: hat },
  collection_viewed: { collection: { id: "gid://shopify/Collection/7", title: "Hats", productVariants: [hat, scarf] } },
  search_submitted: { searchResult: { query: "blue hat", productVariants: [hat] } },
  product_added_to_cart: { cartLine: hatLine },
  product_removed_from_cart: { cartLine: hatLine },
  cart_viewed: { cart },
  checkout_started: { checkout },
  checkout_contact_info_submitted: { checkout },
  checkout_address_info_submitted: { checkout },
  checkout_shipping_info_submitted: { checkout },
  payment_info_submitted: { checkout },
  checkout_completed: { checkout: completed },
  alert_displayed: { alert: { message: "Card declined", target: "$.cart.payment", type: "PAYMENT_ERROR", value: null } },
  ui_extension_errored: { error: { apiVersion: "2026-10", appId: "1", appName: "x", appVersion: "1", extensionName: "e", extensionTarget: "t", message: "m", placementReference: null, trace: "", type: "EXTENSION_USAGE_ERROR" } },
};
