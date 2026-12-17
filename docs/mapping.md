# Name and field mapping

How the pixel translates between its core spec (`archway.event.v1`, see `event-spec.md`) and the other event systems. The code is data, not branching: `packages/pixel/src/shopify/registry.ts` (Shopify), `packages/pixel/src/hydrogen/map.ts` (Hydrogen) and `packages/pixel/src/ga4.ts` (GA4). The "compat.md" column names the section of `compat.md` that gives the Shopify shape.

Rules for every table:

- Money is `amount` as a decimal in Shopify and Hydrogen, and an integer `*_minor` plus `currency` in the core. `toMinor` and `toDecimal` (`src/money.ts`) convert by the currency's exponent. Shopify's `amount` may be a number or a string; both are read. Hydrogen's is a string.
- Personal data (email, phone, names, addresses, order customer id) is dropped on the way to the core. The core has no field for it (event-spec.md, difference 9). Going back from the core to Shopify, those fields are `null`.
- A row marked "no" has no equivalent. The event still reaches Shopify subscribers of `all_events` as a custom event: `name` is the core name and `customData` is the core properties.

## 1. Shopify standard event to core, and back

| Shopify event (compat.md) | Core event | Core properties from Shopify data | Back to Shopify |
|---|---|---|---|
| `page_viewed` (1, 2) | `page` verb, `page_view` | none (the page is read from the window) | `{}` |
| `product_viewed` (1) | `product_viewed` | `product` from `productVariant`, `currency` from its price | `productVariant` rebuilt from `product` and `currency` |
| `collection_viewed` (1) | `product_list_viewed`, `list_type: "collection"` | `list_id` and `list_name` from `collection`, `products` from `productVariants` with `position` | only when `list_type` is `"collection"`; other lists are custom events |
| `search_submitted` (1) | `search_submitted` | `query`, `products` from `searchResult.productVariants` | `searchResult` |
| `product_added_to_cart` (1) | `product_added` | `product` from `cartLine.merchandise` with `cartLine.quantity`, `currency` | `cartLine` with `cost.totalAmount` = price x quantity |
| `product_removed_from_cart` (1) | `product_removed` | same as added | same as added |
| `cart_viewed` (1) | `cart_viewed` | `cart_id`, `currency`, `value_minor` from `cart.cost.totalAmount`, `products` from `cart.lines` | `cart` with `lines` and `totalQuantity` |
| `checkout_started` (1) | `checkout_started` | `checkout_id` from `token`, `currency`, `value_minor` (total, else subtotal), `subtotal_minor`, `shipping_minor`, `tax_minor`, `discount_minor`, `coupon` (a `DISCOUNT_CODE` title), `shipping_method`, `payment_type`, `products` | `checkout` without personal data |
| `checkout_contact_info_submitted` (1) | `checkout_contact_info_submitted` | as `checkout_started` | as `checkout_started` |
| `checkout_address_info_submitted` (1) | `checkout_address_info_submitted` | as `checkout_started` | as `checkout_started` |
| `checkout_shipping_info_submitted` (1) | `checkout_shipping_info_submitted` | as `checkout_started` | as `checkout_started` |
| `payment_info_submitted` (1) | `payment_info_submitted` | as `checkout_started` | as `checkout_started` |
| `checkout_completed` (1) | `purchase_observed` | as `checkout_started`, plus `conversion_key` = `order:<order id>`, `order_id`, `is_first_order` | `checkout.order` = `{ id, customer: { id: null, isFirstOrder } }` |
| `alert_displayed` (1) | `alert_displayed` (custom) | the data as given | the properties as data |
| `ui_extension_errored` (1) | `ui_extension_errored` (custom) | the data as given | the properties as data |

A Shopify payload that cannot become a valid core event is delivered to page subscribers and not collected: a null `cartLine`, a null `cart` with no currency, a checkout with no total or currency, a `checkout_completed` with no order id, a product with no id.

Custom events (`analytics.publish("my_app:thing", data)`) keep their name, are a custom core `track` event, and carry `customData` (compat.md 2). A publish of a name the core refuses (server-only names such as `refund_issued`) still reaches subscribers.

## 2. Core event to Shopify

| Core event | Shopify event | compat.md |
|---|---|---|
| `page` verb | `page_viewed` | 1 |
| `product_viewed` | `product_viewed` | 1 |
| `product_list_viewed`, `list_type: "collection"` | `collection_viewed` | 1 |
| `product_list_viewed`, any other list type | no: custom `product_list_viewed` | 2 |
| `search_submitted` | `search_submitted` | 1 |
| `product_added` | `product_added_to_cart` | 1 |
| `product_removed` | `product_removed_from_cart` | 1 |
| `cart_viewed` | `cart_viewed` | 1 |
| `checkout_started`, `checkout_contact_info_submitted`, `checkout_address_info_submitted`, `checkout_shipping_info_submitted`, `payment_info_submitted` | the same names | 1 |
| `purchase_observed` | `checkout_completed` | 1 |
| `alert_displayed`, `ui_extension_errored` | the same names | 1 |
| `lead_submitted`, `form_submitted`, `video_started`, `video_progress`, `video_completed`, `file_downloaded`, `coupon_*`, `promotion_*`, `product_list_item_selected`, `product_added_to_wishlist`, `user_signed_up`, `user_logged_in`, custom events | no: custom event, `name` = core name, `customData` = properties | 2 |
| `identify`, `alias`, `group`, consent changes | not delivered to Shopify subscribers | none |

Envelope of a delivered event (compat.md 2): `id` (the core event id), `name`, `timestamp` (the core `occurred_at`), `clientId` (the core `identity.instance_id`), `seq`, `type: "standard"`, `context` (`document`, `navigator`, `window`, read from the window at delivery) and `data`. A custom event has `customData` and no `type`.

## 3. Hydrogen 2026-10 bus event to core

| Hydrogen event (compat.md 5a) | Core | Notes |
|---|---|---|
| `page_viewed` | `page` verb | |
| `product_viewed` `{ products[] }` | one `product_viewed` per product | `price` string to `price_minor`; `variantId`, `sku`, `vendor`, `productType`, `variantTitle` map to `variant_id`, `sku`, `brand`, `category`, `variant` |
| `collection_viewed` `{ collection }` | `product_list_viewed` | `list_id` = `collection.id`, `list_name` = `collection.handle`, `list_type: "collection"` |
| `search_viewed` `{ searchTerm }` | `search_submitted` | `query`; an empty term is skipped |
| `cart_viewed` `{ cart }` | `cart_viewed` | `value_minor` from `cost.totalAmount.amount`, else the sum of line price x quantity; skipped when there is no currency |
| `cart_updated` `{ cart, prevCart }` | `cart_updated` (custom) | `cart_id`, `currency`, `value_minor`, `quantity`, `prev_quantity` |
| `product_added_to_cart` | `product_added` | quantity is `currentLine.quantity - prevLine.quantity` (a new line: its quantity); skipped when it did not grow |
| `product_removed_from_cart` | `product_removed` | quantity is `prevLine.quantity - currentLine.quantity` (a removed line: its quantity); skipped when it did not shrink |

A price with no `currencyCode` borrows the cart's currency, then the destination's `currency` option. With none, no `*_minor` is sent. For cart line events, `operation_id` is `<cart id>:<cart updatedAt>:<line id>` and the event time is `eventTimestamp`.

The mapping of Hydrogen bus events to Web Pixels standard events is UNVERIFIED in compat.md (5, "Mapping Hydrogen bus events to Web Pixels"). This table maps to the core, which is the pixel's own spec. Going on to Shopify subscribers uses the table in section 2: `product_added` arrives as `product_added_to_cart` with `cartLine`, and `cart_updated` arrives as a custom event.

## 4. Core event to GA4 (`@archwayai/pixel/ga4`)

Names and parameters are from Google's GA4 events reference. `compat.md` has no GA4 section for events, so every row here is sourced from Google's page and is not in `compat.md`. `value` is the items' total without shipping or tax. Amounts are decimals.

| Core event | GA4 event | Parameters |
|---|---|---|
| `page` verb | `page_view` | `page_path`, `page_title` (both as the event carries them: on an account, order, checkout or cart page the path is cut and there is no title) |
| `product_viewed` | `view_item` | `currency`, `value`, `items` |
| `product_list_viewed` | `view_item_list` | `item_list_id`, `item_list_name`, `items` |
| `product_list_item_selected` | `select_item` | `item_list_id`, `item_list_name`, `items` |
| `promotion_viewed` | `view_promotion` | `creative_name`, `creative_slot`, `promotion_id`, `promotion_name` |
| `promotion_selected` | `select_promotion` | same as above |
| `search_submitted` | `search` | `search_term` |
| `product_added` | `add_to_cart` | `currency`, `value`, `items` |
| `product_removed` | `remove_from_cart` | `currency`, `value`, `items` |
| `product_added_to_wishlist` | `add_to_wishlist` | `currency`, `value`, `items` |
| `cart_viewed` | `view_cart` | `currency`, `value`, `items` |
| `checkout_started` | `begin_checkout` | `currency`, `value`, `coupon`, `items` |
| `checkout_shipping_info_submitted` | `add_shipping_info` | as `begin_checkout`, plus `shipping_tier` |
| `payment_info_submitted` | `add_payment_info` | as `begin_checkout`, plus `payment_type` |
| `purchase_observed` | `purchase` | as `begin_checkout`, plus `transaction_id`, `tax`, `shipping` |
| `refund_issued` | `refund` | `currency`, `transaction_id`, `value`, `items` |
| `user_signed_up` | `sign_up` | `method` |
| `user_logged_in` | `login` | `method` |
| `lead_submitted` | `generate_lead` | `currency`, `value` |
| `form_submitted` | `form_submit` | `form_id`, `form_name` |
| `video_started`, `video_progress`, `video_completed` | `video_start`, `video_progress`, `video_complete` | `video_title`, `video_provider`, `video_percent` |
| `file_downloaded` | `file_download` | `file_name`, `file_extension`, `link_url` |
| `checkout_contact_info_submitted`, `checkout_address_info_submitted`, `coupon_*`, custom events, consent, identify, alias, group | none | |

A GA4 item has `item_id` (the SKU, else the product id), `item_name`, `item_brand`, `item_category`, `item_variant`, `price`, `quantity`, `index`, `item_list_id`, `item_list_name`, `coupon`.
