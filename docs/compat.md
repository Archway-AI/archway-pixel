# Compatibility contract: Shopify, Hydrogen, Google and ad-platform names

- **Date verified:** 2026-12-06. Every row was checked against the source named in its row on this date.
- **Shopify Web Pixels API:** unversioned docs at `https://shopify.dev/docs/api/web-pixels-api`, read as Markdown (`<page>.md`) on 2026-12-06.
- **Shopify Web Pixels published types:** `@shopify/web-pixels-extension@2.18.0` on npm (last modified 2026-11-18). Its `.d.ts` files were read to settle optionality and envelope fields.
- **Shopify Customer Privacy API:** unversioned docs at `https://shopify.dev/docs/api/customer-privacy`. The Shopify cookie policy says "Last updated: November 20, 2026".
- **Hydrogen, current:** docs `api_version: 2026-10`. The latest npm release on GitHub is `@shopify/hydrogen@2026.10.4` (2026-12-01).
- **Hydrogen, legacy:** docs `api_version: 2026-04`. The latest legacy releases are `@shopify/hydrogen@2026.4.9` and `@shopify/hydrogen-react@2026.4.6` (2026-11-26). Hydrogen 2026-07 does not exist: `/docs/api/hydrogen/2026-07/...` redirects to 2026-10.
- **Google Consent Mode:** developers.google.com, read 2026-12-06.
- **GPC:** W3C Working Draft of 24 September 2026, `https://www.w3.org/TR/2026/WD-gpc-20260924/`.

**Source class tags** (used in the Verified tables):

- `[doc]`: the official doc page text.
- `[src@tag]`: Shopify's own source code at a release tag on github.com/Shopify/hydrogen. This is primary, but it is not documentation.
- `[npm]`: Shopify's published type declarations in `@shopify/web-pixels-extension@2.18.0`. Primary, but types only, not runtime behaviour.
- `[hl]`: a search-engine highlight of the official page. The page itself was not read in full, so treat it as weaker evidence.

"UNVERIFIED" means that no current primary source was found. Do not fill these items in from memory.

---

## 1. Web Pixels standard customer events

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| Event list (complete, 15) | `alert_displayed`, `cart_viewed`, `checkout_address_info_submitted`, `checkout_completed`, `checkout_contact_info_submitted`, `checkout_shipping_info_submitted`, `checkout_started`, `collection_viewed`, `page_viewed`, `payment_info_submitted`, `product_added_to_cart`, `product_removed_from_cart`, `product_viewed`, `search_submitted`, `ui_extension_errored` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events |
| `page_viewed.data` | `PixelEventsPageViewedData`: "No additional data is provided by design. Use the event context to get the page metadata." `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/page_viewed |
| `product_viewed.data` | `{ productVariant: ProductVariant }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/product_viewed |
| `collection_viewed.data` | `{ collection: Collection }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/collection_viewed |
| `search_submitted.data` | `{ searchResult: SearchResult }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/search_submitted |
| `product_added_to_cart.data` | `{ cartLine: CartLine \| null }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/product_added_to_cart |
| `product_removed_from_cart.data` | `{ cartLine: CartLine \| null }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/product_removed_from_cart |
| `cart_viewed.data` | `{ cart: Cart \| null }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/cart_viewed |
| `checkout_started.data` | `{ checkout: Checkout }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_started |
| `checkout_contact_info_submitted.data` | `{ checkout: Checkout }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_contact_info_submitted |
| `checkout_address_info_submitted.data` | `{ checkout: Checkout }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_address_info_submitted |
| `checkout_shipping_info_submitted.data` | `{ checkout: Checkout }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_shipping_info_submitted |
| `payment_info_submitted.data` | `{ checkout: Checkout }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/payment_info_submitted |
| `checkout_completed.data` | `{ checkout: Checkout }`. Fired once per checkout, usually on the Thank you page. With upsells or post-purchase, it fires on the first upsell page and not again on Thank you. If that page fails to load, the event does not fire. `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_completed |
| `alert_displayed.data` | `{ alert: AlertDisplayed }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/alert_displayed |
| `ui_extension_errored.data` | `{ error: UiExtensionError }` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/ui_extension_errored |
| `Checkout.order.id` | "ID will be null for all events except checkout_completed." `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_completed |
| `Checkout.transactions` | "Certain transactions, such as credit card transactions, may only be present in the checkout_completed event." `[doc]` | same |
| Checkout Extensibility-only fields | The doc says these exist "only if the shop has upgraded to Checkout Extensibility": `buyerAcceptsEmailMarketing`, `buyerAcceptsSmsMarketing`, `delivery`, `discountsAmount`, `localization`, `smsMarketingPhone`, `CheckoutLineItem.finalLinePrice/lineComponents/properties/sellingPlanAllocation`, `OrderCustomer.isFirstOrder`, `Transaction.paymentMethod`. `[doc]` | same |
| Protected customer data | `email` needs `read_customer_email`. `phone` and `smsMarketingPhone` need `read_customer_phone`. `MailingAddress` name fields need `read_customer_name`, and the address fields need `read_customer_address`. `[doc]` | same |
| `DeliveryOption.type` values | `pickup`, `pickupPoint`, `shipping`, `local` `[doc]` | same |
| `DeliveryOption.targetLineItems` | Matches `lineItems[].id` or `lineItems[].lineComponents[].id`. When the field is absent, do not read it as "fulfills no items". `[doc]` | same |
| `DiscountApplication` enums | `allocationMethod`: `ACROSS`, `EACH`. `targetSelection`: `ALL`, `ENTITLED`, `EXPLICIT`. `targetType`: `LINE_ITEM`, `SHIPPING_LINE`. `type`: `AUTOMATIC`, `DISCOUNT_CODE`, `MANUAL`, `SCRIPT`. For `DISCOUNT_CODE`, `title` holds the code. `[doc]` | same |
| `TransactionPaymentMethod.type` values | `creditCard`, `redeemable`, `deferred`, `local`, `manualPayment`, `paymentOnDelivery`, `wallet`, `offsite`, `customOnSite`, `other` `[doc]` | same |
| DOM events (not standard) | `clicked`, `form_submitted`, `input_blurred`, `input_changed`, `input_focused` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/dom-events |
| Advanced DOM events (needs a special scope; heatmap or session-recording apps only) | `advanced_dom_available`, `advanced_dom_changed`, `advanced_dom_clicked`, `advanced_dom_clipboard`, `advanced_dom_form_submitted`, `advanced_dom_input_blurred`, `advanced_dom_input_changed`, `advanced_dom_input_focused`, `advanced_dom_mouse_moved`, `advanced_dom_scrolled`, `advanced_dom_selection_changed`, `advanced_dom_window_resized` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/advanced-dom-events |
| Theme "standard storefront events" (a separate system, not Web Pixels) | DOM `CustomEvent`s that themes dispatch: `shopify:cart:attributes-update`, `shopify:cart:discount-update`, `shopify:cart:error`, `shopify:cart:lines-update`, `shopify:cart:note-update`, `shopify:cart:view`, `shopify:collection:update`, `shopify:collection:view`, `shopify:page:view`, `shopify:product:select`, `shopify:product:view`, `shopify:search:update` `[doc]` | https://shopify.dev/docs/api/storefront-events-and-actions/events |

### TypeScript shapes

These shapes were generated mechanically from the 15 event pages and the `init` page. The parser found no conflicts between pages. The doc pages do not state optionality, so it was checked against the published `.d.ts` `[npm]`: no standard-event field is declared optional (`?:`), so every field is present and may be `null` only where shown. Two exceptions are marked `?` below: the docs list `CheckoutLineItem.lineComponents` and `DeliveryOption.targetLineItems`, but the 2.18.0 types do not have them, and the docs say `targetLineItems` can be absent. The two enum types are string enums in the types; their values are written here as string unions `[npm]`.

```ts
type AlertDisplayed = { message: string; target: string; type: AlertDisplayedType; value: string | null };
type AlertDisplayedType = 'CHECKOUT_ERROR' | 'CONTACT_ERROR' | 'DELIVERY_ERROR' | 'DISCOUNT_ERROR' | 'INPUT_INVALID' | 'INPUT_REQUIRED' | 'INVENTORY_ERROR' | 'MERCHANDISE_ERROR' | 'PAYMENT_ERROR';
type Attribute = { key: string; value: string };
type Cart = { attributes: Attribute[]; cost: CartCost; id: string | null; lines: CartLine[]; totalQuantity: number };
type CartCost = { totalAmount: MoneyV2 };
type CartLine = { cost: CartLineCost; merchandise: ProductVariant; quantity: number };
type CartLineCost = { totalAmount: MoneyV2 };
type Checkout = { attributes: Attribute[]; billingAddress: MailingAddress | null; buyerAcceptsEmailMarketing: boolean; buyerAcceptsSmsMarketing: boolean; currencyCode: string | null; delivery: Delivery | null; discountApplications: DiscountApplication[]; discountsAmount: MoneyV2 | null; email: string | null; lineItems: CheckoutLineItem[]; localization: Localization; order: Order | null; phone: string | null; shippingAddress: MailingAddress | null; shippingLine: ShippingRate | null; smsMarketingPhone: string | null; subtotalPrice: MoneyV2 | null; token: string | null; totalPrice: MoneyV2 | null; totalTax: MoneyV2; transactions: Transaction[] };
type CheckoutLineItem = { discountAllocations: DiscountAllocation[]; finalLinePrice: MoneyV2; id: string | null; lineComponents?: CheckoutLineItemComponent[] /* docs only; not in npm 2.18.0 */; properties: Property[]; quantity: number; sellingPlanAllocation: SellingPlanAllocation | null; title: string | null; variant: ProductVariant | null };
type CheckoutLineItemComponent = { discountAllocations: DiscountAllocation[]; finalLinePrice: MoneyV2; id: string | null; properties: Property[]; quantity: number; sellingPlanAllocation: SellingPlanAllocation | null; title: string | null; variant: ProductVariant | null };
type Collection = { id: string; productVariants: ProductVariant[]; title: string };
type Country = { isoCode: string | null };
type Delivery = { selectedDeliveryOptions: DeliveryOption[] };
type DeliveryOption = { cost: MoneyV2 | null; costAfterDiscounts: MoneyV2 | null; description: string | null; handle: string; targetLineItems?: string[] /* docs only; may be absent */; title: string | null; type: string };
type DiscountAllocation = { amount: MoneyV2; discountApplication: DiscountApplication };
type DiscountApplication = { allocationMethod: string; targetSelection: string; targetType: string; title: string; type: string; value: MoneyV2 | PricingPercentageValue };
type Image = { src: string | null };
type Language = { isoCode: string };
type Localization = { country: Country; language: Language; market: Market };
type MailingAddress = { address1: string | null; address2: string | null; city: string | null; country: string | null; countryCode: string | null; firstName: string | null; lastName: string | null; phone: string | null; province: string | null; provinceCode: string | null; zip: string | null };
type Market = { handle: string | null; id: string | null };
type MoneyV2 = { amount: number; currencyCode: string };            // amount is a NUMBER in Web Pixels (Hydrogen 2026-10 uses string; see section 5)
type Order = { customer: OrderCustomer | null; id: string | null };
type OrderCustomer = { id: string | null; isFirstOrder: boolean | null };
type PixelEventsAlertDisplayedData = { alert: AlertDisplayed };
type PixelEventsCartViewedData = { cart: Cart | null };
type PixelEventsCheckoutAddressInfoSubmittedData = { checkout: Checkout };
type PixelEventsCheckoutCompletedData = { checkout: Checkout };
type PixelEventsCheckoutContactInfoSubmittedData = { checkout: Checkout };
type PixelEventsCheckoutShippingInfoSubmittedData = { checkout: Checkout };
type PixelEventsCheckoutStartedData = { checkout: Checkout };
type PixelEventsCollectionViewedData = { collection: Collection };
type PixelEventsPageViewedData = {};                                 // "No additional data is provided by design"
type PixelEventsPaymentInfoSubmittedData = { checkout: Checkout };
type PixelEventsProductAddedToCartData = { cartLine: CartLine | null };
type PixelEventsProductRemovedFromCartData = { cartLine: CartLine | null };
type PixelEventsProductViewedData = { productVariant: ProductVariant };
type PixelEventsSearchSubmittedData = { searchResult: SearchResult };
type PixelEventsUiExtensionErroredData = { error: UiExtensionError };
type PricingPercentageValue = { percentage: number };
type Product = { id: string | null; title: string; type: string | null; untranslatedTitle: string | null; url: string | null; vendor: string };
type ProductVariant = { id: string | null; image: Image | null; price: MoneyV2; product: Product; sku: string | null; title: string | null; untranslatedTitle: string | null };
type Property = { key: string; value: string };
type SearchResult = { productVariants: ProductVariant[]; query: string };
type SellingPlan = { id: string; name: string };
type SellingPlanAllocation = { sellingPlan: SellingPlan };
type ShippingRate = { price: MoneyV2 };
type Transaction = { amount: MoneyV2; gateway: string; paymentMethod: TransactionPaymentMethod };
type TransactionPaymentMethod = { name: string; type: string };
type UiExtensionError = { apiVersion: string; appId: string; appName: string; appVersion: string; extensionName: string; extensionTarget: string; message: string; placementReference: string | null; trace: string; type: UiExtensionErrorType };
type UiExtensionErrorType = 'EXTENSION_USAGE_ERROR';

type StandardEventDataMap = {
  page_viewed: PixelEventsPageViewedData;
  product_viewed: PixelEventsProductViewedData;
  collection_viewed: PixelEventsCollectionViewedData;
  search_submitted: PixelEventsSearchSubmittedData;
  product_added_to_cart: PixelEventsProductAddedToCartData;
  product_removed_from_cart: PixelEventsProductRemovedFromCartData;
  cart_viewed: PixelEventsCartViewedData;
  checkout_started: PixelEventsCheckoutStartedData;
  checkout_contact_info_submitted: PixelEventsCheckoutContactInfoSubmittedData;
  checkout_address_info_submitted: PixelEventsCheckoutAddressInfoSubmittedData;
  checkout_shipping_info_submitted: PixelEventsCheckoutShippingInfoSubmittedData;
  payment_info_submitted: PixelEventsPaymentInfoSubmittedData;
  checkout_completed: PixelEventsCheckoutCompletedData;
  alert_displayed: PixelEventsAlertDisplayedData;
  ui_extension_errored: PixelEventsUiExtensionErroredData;
};
```

### Discrepancies and UNVERIFIED

- **Brief vs docs:** the brief listed 15 events, and the docs list the same 15. The docs have no variant of `checkout_address_info_submitted`, no customer-account event and no `cart_updated` event among the Web Pixels standard events.
- **Newer cart events exist only elsewhere.** The cart events are theme DOM events (`shopify:cart:*`, a separate API). In Hydrogen 2026-10, `cart_updated` is a bus event (section 5). Neither one is a Web Pixels standard event.
- **Enum values: verified.** The published types declare string enums, for example `CheckoutError = "CHECKOUT_ERROR"` and `ExtensionUsageError = "EXTENSION_USAGE_ERROR"`. All nine `AlertDisplayedType` values match the docs `[npm]`.
- **Docs vs published types.** `CheckoutLineItem.lineComponents` (and the `CheckoutLineItemComponent` type) and `DeliveryOption.targetLineItems` are in the docs but not in `@shopify/web-pixels-extension@2.18.0`. Treat both as optional when reading events.
- **Documented `alert_displayed` fields:** `target` is "the part of the page the alert relates to". It follows the Shopify Functions target format, for example `cart.deliveryGroups[0].deliveryAddress.address1`. `value` is "the value of the field at the time the alert was displayed or null if the alert did not relate to an individual field".

---

## 2. Event envelope

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| `id` | `string`: "The ID of the customer event" `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-events/checkout_completed (identical on all 15 event pages) |
| `name` | `string` `[doc]` | same |
| `timestamp` | `string`, ISO 8601 `[doc]` | same |
| `clientId` | `string`: "The client-side ID of the customer, provided by Shopify" `[doc]` | same |
| `seq` | `number`: "The sequence index number of the event." `[doc]` | same |
| `type` | `'standard'` on standard events. DOM events have `type: 'dom'`. `[doc]` | same; https://shopify.dev/docs/api/web-pixels-api/dom-events/clicked |
| `context` | `Context { document, navigator, window }`, a snapshot of the top frame `[doc]` | same |
| `data` | the per-event payload (section 1) `[doc]` | same |
| DOM event envelope | `{ clientId, data, id, name, seq, timestamp, type: 'dom' }`. There is no `context` field. `[doc]` + `[npm]` | https://shopify.dev/docs/api/web-pixels-api/dom-events/clicked ; https://www.npmjs.com/package/@shopify/web-pixels-extension (v2.18.0, `build/ts/types/*.d.ts`) |
| Custom event envelope | `{ id, clientId, name, timestamp, context, customData }` in a doc code comment `[doc]`. The published type adds `seq: number` and `type: 'custom'`, and types `customData` as `Record<string, unknown> \| null` `[npm]`. | https://shopify.dev/docs/api/web-pixels-api/emitting-data ; https://www.npmjs.com/package/@shopify/web-pixels-extension (v2.18.0, `build/ts/types/*.d.ts`) |
| `EventType` values | `'standard'`, `'custom'`, `'dom'`, `'advanced-dom'`, `'meta'` `[npm]` | https://www.npmjs.com/package/@shopify/web-pixels-extension (v2.18.0, `build/ts/types/*.d.ts`) |
| `customData` | "Anything published to the custom event is passed to the `customData` field." `[doc]` | same |

### TypeScript shapes

```ts
type Location = { hash: string; host: string; hostname: string; href: string; origin: string; pathname: string; port: string; protocol: string; search: string };
type WebPixelsDocument = { characterSet: string; location: Location; referrer: string; title: string };
type WebPixelsNavigator = { cookieEnabled: boolean; language: string; languages: ReadonlyArray<string>; userAgent: string };
type Screen = { height: number; width: number };
type WebPixelsWindow = { innerHeight: number; innerWidth: number; location: Location; origin: string; outerHeight: number; outerWidth: number; pageXOffset: number; pageYOffset: number; screen: Screen; screenX: number; screenY: number; scrollX: number; scrollY: number };
type Context = { document: WebPixelsDocument; navigator: WebPixelsNavigator; window: WebPixelsWindow };

type PixelEventsStandardEvent<N extends keyof StandardEventDataMap = keyof StandardEventDataMap> = {
  clientId: string; context: Context; data: StandardEventDataMap[N]; id: string; name: N; seq: number; timestamp: string; type: 'standard';
};
// Custom event, per the published type [npm]:
type PixelEventsCustomEvent = { clientId: string; context: Context; customData: Record<string, unknown> | null; id: string; name: string; seq: number; timestamp: string; type: 'custom' };
```

### Discrepancies and UNVERIFIED

- **Custom event `seq` and `type`: verified from the published types, not the doc pages.** The doc comment shows neither field; `@shopify/web-pixels-extension@2.18.0` declares `seq: number` and `type: EventType.Custom` (`'custom'`).
- **Custom event `name` prefix: inconsistent in the docs.** The example subscribes to `'my_app:my_custom_event'`, but the comment shows `name: "my_custom_event"` without the prefix. It is UNVERIFIED whether the runtime `name` keeps the `my_app:` prefix. Store the name exactly as received.
- **`navigator.language`:** the doc text says "The `null` value is returned when this is unknown", but the doc type is `string`. Treat it as `string | null` defensively.
- **Lax sandbox URLs:** the Help Center says page-URL detection inside the lax (custom pixel) sandbox returns a sandbox URL. Use `event.context.document.location` from `page_viewed` for the real URL. Source: https://help.shopify.com/en/manual/promoting-marketing/pixels/overview

---

## 3. `analytics`, `init`, `browser`, `settings`, sandbox and permissions

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| `analytics.subscribe` | `(eventName: string, event_callback: Function) => Promise<undefined>` `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-api/analytics |
| Multi-event subscriptions | `all_events`, `all_standard_events`, `all_custom_events`, `all_dom_events`. "The contents of these event subscriptions are subject to change." `[doc]` | https://shopify.dev/docs/api/web-pixels-api |
| Publish custom events (storefront) | `Shopify.analytics.publish(event_name, event_data)` from theme Liquid or theme app extensions `[doc]` | https://shopify.dev/docs/api/web-pixels-api/emitting-data |
| Publish custom events (UI extensions) | `analytics.publish('my_app:event_name', event_data)` on the checkout or customer-account UI extension Standard API `[doc]` | same |
| Standard events cannot be published | "partners and merchants cannot publish standard events. `Shopify.analytics.publish` only exposes the method to publish custom events." `[doc]` | same |
| Custom event naming | Prefix the name with an app name or unique id, for example `my_app:event_name`. `[doc]` | same |
| Custom events are untrusted | "Custom events can be published by users, other developers and even visitors from their browser console." `[doc]` | same |
| `Shopify.analytics.visitor` | `(visitorInfo: { email?: string; phone?: string }, options?: { appId?: string }) => boolean` on the storefront. In UI extensions, `analytics.visitor({email?, phone?}) => Promise<VisitorResult>`, where `result.type === 'success'` or there is an error. `[doc]` | same |
| `init` | `{ context: Context; customerPrivacy: CustomerPrivacyData; data: RegisterInitData }`, a snapshot at page render `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-api/init |
| `init.data` | `{ cart: Cart \| null; customer: Customer \| null; purchasingCompany: PurchasingCompany \| null; shop: Shop }` `[doc]`. The published type is looser: `customer: Partial<Customer> \| null` and `cart: Partial<Cart> \| null`, so any of their fields may be missing `[npm]`. | same; https://www.npmjs.com/package/@shopify/web-pixels-extension (v2.18.0, `build/ts/types/*.d.ts`) |
| `browser.cookie` | `get: (name?: string) => Promise<string>`. `set: (cookieOrName: string, value?: string) => Promise<string>`, which accepts `'k=v; expires=...'` or `(name, value)`. Runs in the top frame. `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-api/browser |
| `browser.localStorage` and `browser.sessionStorage` | `clear(): Promise<void>`, `getItem(key): Promise<string\|null>`, `key(index): Promise<string\|null>`, `length(): Promise<number>`, `removeItem(key): Promise<void>`, `setItem(key, value: any): Promise<void>` `[doc]` | same |
| `browser.sendBeacon` | `(url: string, body?: string) => Promise<boolean>`. **Deprecated:** use `fetch(url, { keepalive: true })`. `[doc]` | same |
| `settings` | `Record<string, any>`, set through the GraphQL Admin API. **App pixels only.** Custom pixels have no `settings`. `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-api/settings ; https://shopify.dev/docs/api/web-pixels-api |
| `customerPrivacy.subscribe` | `(eventName: string, event_callback: Function) => Promise<undefined>`. The only accepted event name is `visitorConsentCollected`. The callback receives `event.customerPrivacy: CustomerPrivacyData`. `[doc]` | https://shopify.dev/docs/api/web-pixels-api/standard-api/customerprivacy ; https://shopify.dev/docs/api/web-pixels-api/pixel-privacy |
| App pixel registration | `import {register} from '@shopify/web-pixels-extension'; register(({analytics, browser, init, settings, customerPrivacy}) => {...})` `[doc]` | https://shopify.dev/docs/api/web-pixels-api ; .../standard-api/customerprivacy |
| Custom pixel globals | `analytics`, `browser` and `init` are already destructured. The customerPrivacy example uses `api.customerPrivacy.subscribe(...)`. `[doc]` | same |
| Strict sandbox (app pixels) | Runs in a **Web Worker**. Allowed globals: `self`, `console`, timers, `fetch` and its related globals. "Many globals will be explicitly overwritten to be `undefined`." There is no `window.document`. `[doc]` | https://shopify.dev/docs/apps/build/marketing-analytics/pixels |
| Lax sandbox (custom pixels) | An `iframe` with `sandbox="allow-scripts allow-forms"`. It cannot reach the top frame. `window.href` returns the sandbox URL. `[doc]` | same |
| Sandbox limits | No UI rendering. No DOM scraping for events, metadata, email or phone, outbound clicks, scrolling or heatmaps. `[doc]` | https://help.shopify.com/en/manual/promoting-marketing/pixels/overview |
| `shopify.extension.toml` | `type = "web_pixel_extension"`. `runtime_context = "strict"` is required. `[customer_privacy]` has `analytics`, `marketing` and `preferences` as booleans, and `sale_of_data` as `"enabled" \| "disabled" \| "ldu"`. `[doc]` | https://shopify.dev/docs/apps/build/marketing/build-web-pixels |
| Permission defaults | With no `[customer_privacy]` section, the defaults are `marketing: true`, `analytics: true`, `sale_of_data: "enabled"`. To override them, declare all four purposes. If all purposes are `false`, the pixel is strictly necessary and loads without consent. `[doc]` | same |
| Loading rule | "Shopify's pixel manager will only load your pixel if there is visitor permission for all of the settings that your pixels declares as required." `[doc]` | https://shopify.dev/docs/api/web-pixels-api/pixel-privacy |
| Purpose meanings | `analytics`: how customers interact with the site. `marketing`: ads and marketing based on interests. `preferences`: persist preferences and personalize. `sale_of_data`: data sale or sharing. For `sale_of_data`, `ldu` means the pixel still fires on opt-out because it uses limited data use. `[doc]` | https://shopify.dev/docs/apps/build/marketing/build-web-pixels |

### TypeScript shapes

```ts
type CustomerPrivacyData = { analyticsProcessingAllowed: boolean; marketingAllowed: boolean; preferencesProcessingAllowed: boolean; saleOfDataAllowed: boolean };
type Customer = { email: string | null; firstName: string | null; id: string; lastName: string | null; ordersCount: number | null; phone: string | null };
type PurchasingCompany = { company: PurchasingCompanyCompany; location: PurchasingCompanyLocation };
type PurchasingCompanyCompany = { externalId: string | null; id: string; name: string };
type PurchasingCompanyLocation = { externalId: string | null; id: string; name: string };
type Shop = { countryCode: string; myshopifyDomain: string; name: string; paymentSettings: ShopPaymentSettings; storefrontUrl: string | null };
type ShopPaymentSettings = { currencyCode: string };
type RegisterInitData = { cart: Partial<Cart> | null; customer: Partial<Customer> | null; purchasingCompany: PurchasingCompany | null; shop: Shop };   // Partial<> per [npm]; the doc page shows Cart / Customer
type RegisterInit = { context: Context; customerPrivacy: CustomerPrivacyData; data: RegisterInitData };

// Docs: subscribe returns Promise<undefined>. Published types: it returns an unsubscribe function () => boolean. Code must handle both.
type Analytics = { subscribe(eventName: string, cb: (event: any) => void): Promise<undefined> | (() => boolean) };
type PixelCustomerPrivacyApi = { subscribe(eventName: 'visitorConsentCollected', cb: (event: { customerPrivacy: CustomerPrivacyData }) => void): Promise<undefined> | (() => boolean) };
type BrowserCookie = { get(name?: string): Promise<string>; set(cookieOrName: string, value?: string): Promise<string> };
type BrowserStorage = { clear(): Promise<void>; getItem(key: string): Promise<string | null>; key(index: number): Promise<string | null>; length(): Promise<number>; removeItem(key: string): Promise<void>; setItem(key: string, value: any): Promise<void> };
type Browser = { cookie: BrowserCookie; localStorage: BrowserStorage; sessionStorage: BrowserStorage; /** @deprecated */ sendBeacon(url: string, body?: string): Promise<boolean> };
type StandardApi = { analytics: Analytics; browser: Browser; init: RegisterInit; settings: Record<string, any> /* app pixels only */; customerPrivacy: PixelCustomerPrivacyApi };
```

### Discrepancies and UNVERIFIED

- **`analytics.publish` is not on the pixel's `analytics` object.** The Standard API `analytics` page documents only `subscribe`. Publishing is `Shopify.analytics.publish` on the storefront, or `analytics.publish` in UI extensions.
- **Unsubscribe: docs and published types disagree.** The doc pages type `analytics.subscribe` and `customerPrivacy.subscribe` as `=> Promise<undefined>` and describe no way to unsubscribe. The published `ExtensionApi` type declares that both return `() => boolean`, an unsubscribe function `[npm]`. Runtime behaviour is UNVERIFIED; do not depend on unsubscribing.
- **Consent event names in the types.** `TrackingEvents` in the published types also has `analyticsConsentAccepted` and `analyticsConsentDeclined` `[npm]`. The docs say `visitorConsentCollected` is the only accepted event; use only that one.
- **`all_events` content.** The published type is `StandardEvent | CustomEvent | DomEvent`; advanced DOM events are not in it `[npm]`.
- **Pixel privacy names differ from the storefront event.** Inside the sandbox, consent uses `analyticsProcessingAllowed` and `preferencesProcessingAllowed`. The storefront `visitorConsentCollected` `detail` uses `analyticsAllowed` and `preferencesAllowed` (section 4).
- **Web Worker vs sandboxed iframe:** these are confirmed. The app pixel is a Web Worker in the strict sandbox, and the custom pixel is a sandboxed iframe in the lax sandbox.

---

## 4. Customer Privacy API (`window.Shopify.customerPrivacy`)

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| Loading (Liquid theme) | `window.Shopify.loadFeatures([{ name: 'consent-tracking-api', version: '1.0' }], error => {...})`. When it loads, the API is at `window.Shopify.customerPrivacy`. `[doc]` | https://shopify.dev/docs/api/customer-privacy |
| `analyticsProcessingAllowed()` | `() => boolean` `[doc]` | same |
| `marketingAllowed()` | `() => boolean` `[doc]` | same |
| `preferencesProcessingAllowed()` | `() => boolean` `[doc]` | same |
| `saleOfDataAllowed()` | `() => boolean` `[doc]` | same |
| How `...Allowed()` decides | It combines the merchant settings, the visitor's location and the consent the visitor gave. In regions that require consent, non-essential purposes are denied by default. In other regions, every purpose is allowed by default. `[doc]` | same |
| `currentVisitorConsent()` | Returns `{ marketing, analytics, preferences, sale_of_data }`, each `'yes' \| 'no' \| ''`. Here `''` means not yet granted or denied. It does not include location or merchant configuration. `[doc]` | same |
| `setTrackingConsent(consent, callback)` | `consent` keys: `analytics`, `marketing`, `preferences` and `sale_of_data` (all booleans), plus `metafields`. The callback form is documented. `[doc]` | same |
| Partial `setTrackingConsent` | Keys that are left out keep their value. The doc example: after `setTrackingConsent({"analytics":true})`, `currentVisitorConsent()` is `{marketing:'',analytics:'yes',preferences:'',sale_of_data:''}`. After `setTrackingConsent({"sale_of_data":false})`: "The `sale_of_data` opt-out is saved. The `analytics` consent isn't affected", giving `{marketing:'',analytics:'yes',preferences:'',sale_of_data:'no'}`. `[doc]` | same |
| `sale_of_data` meaning | `true` allows sale or sharing, and `false` opts out. Enforced independently of consent. `[doc]` | same |
| Headless keys for `setTrackingConsent` | `headlessStorefront: true`, `checkoutRootDomain`, `storefrontRootDomain`, `storefrontAccessToken` `[doc]` | same |
| `metafields` | `Array<{ key: string /* ≤25 chars */; value: string \| null /* ≤100 chars; null deletes */ }>`. The total must be under 250 chars. Read it back with `getTrackingConsentMetafield(key)`. `[doc]` | same |
| `shouldShowBanner()` | `() => boolean`. `true` if consent is not already set and the visitor is in a banner region. `[doc]` | same |
| `saleOfDataRegion()` | `() => boolean`. `true` if the visitor is in a region configured for data sale opt-out. `[doc]` | same |
| `getRegion()` | `() => string`: an ISO 3166-2 country code plus an optional 1 to 3 character region code, with no separator. Examples: `"USCA"`, `"CAON"`, `"IEL"`, `"GBENG"`. Returns `""` if unknown. `[doc]` | same |
| `consentId()` | Returns the visitor's consent id, used in the merchant's consent audit log. The return type is not stated. `[doc]` | same |
| `visitorConsentCollected` | A `document` event: `document.addEventListener("visitorConsentCollected", e => e.detail)`. It is published only when consent changes, not when the listener is added. `[doc]` | same |
| `visitorConsentCollected.detail` (doc example) | `{ marketingAllowed, saleOfDataAllowed, analyticsAllowed, preferencesAllowed }`, all booleans `[doc]` | same |
| `visitorConsentCollected.detail` (Hydrogen type) | Adds `firstPartyMarketingAllowed` and `thirdPartyMarketingAllowed` (booleans) `[doc]` | https://shopify.dev/docs/api/hydrogen/2026-04/hooks/usecustomerprivacy |
| GPC handling | "The GPC signal is automatically collected and honored in regions configured for data sale opt-out and cannot be adjusted through `setTrackingConsent`." In those regions, `sale_of_data` is set to `false`. `[doc]` | https://shopify.dev/docs/api/customer-privacy |
| Cookie rule | "Never read/modify any Shopify cookies directly … always use this API." Record consent only on a visitor action. `[doc]` | same |
| Cookie banner API | `privacyBanner.showPreferences(): Promise`, the global `window.privacyBanner` `[doc]` | same |
| Consent cookie (current policy) | `_shopify_cmp`: "Stores the visitor's consent preferences for the store", 1 year, necessary. The other storefront cookies are `_shopify_essential`, `_shopify_analytics` (analytics) and `_shopify_marketing` (marketing). `[doc]` | https://www.shopify.com/legal/cookies |
| Headless script URLs | `https://cdn.shopify.com/shopifycloud/consent-tracking-api/v0.2/consent-tracking-api.js` and the banner script `https://cdn.shopify.com/shopifycloud/privacy-banner/storefront-banner.js` `[src@tag]` | https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.10.4/packages/hydrogen/src/core/shopify-scripts/constants.ts ; legacy: https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.4.9/packages/hydrogen/src/customer-privacy/ShopifyCustomerPrivacy.tsx |
| Loaded events | `consentTrackingApiLoaded` (Event). In legacy Hydrogen, `shopifyCustomerPrivacyApiLoaded` (`CustomEvent<null>`). `[src@tag]`, and `[doc]` for the second | same; https://shopify.dev/docs/api/hydrogen/2026-04/hooks/usecustomerprivacy |
| Promise form of `setTrackingConsent` | Hydrogen 2026-10 types it as `(consent: Record<string, unknown>) => Promise<unknown>`. The 2026-10 docs `await` it. `[src@tag]` | https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.10.4/packages/hydrogen/src/globals.ts ; https://shopify.dev/docs/storefronts/hydrogen/analytics |
| Other methods named in Shopify source | `doesMerchantSupportGranularConsent`, `firstPartyMarketingAllowed`, `getCCPAConsent`, `getTrackingConsent`, `shouldShowGDPRBanner`, `thirdPartyMarketingAllowed`. Optional properties: `consentStatus: 'loading' \| 'loaded'` and `config`. `[src@tag]` | legacy `ShopifyCustomerPrivacy.tsx` (above) |
| Headless consent persistence | Hydrogen manages the Shopify session on the server, so consent persists and checkout honours it. Headless consent must go through a Storefront API proxy on the store domain, because Shopify uses HTTP-only cookies. `[doc]` | https://shopify.dev/docs/api/customer-privacy ; https://shopify.dev/docs/storefronts/headless/legacy/hydrogen/analytics/consent |

### TypeScript shapes

```ts
type ConsentValue = 'yes' | 'no' | '';
type VisitorConsentValues = { marketing: ConsentValue; analytics: ConsentValue; preferences: ConsentValue; sale_of_data: ConsentValue };
type SetTrackingConsentInput = {
  analytics?: boolean; marketing?: boolean; preferences?: boolean; sale_of_data?: boolean;
  metafields?: Array<{ key: string; value: string | null }>;
  // headless only:
  headlessStorefront?: true; checkoutRootDomain?: string; storefrontRootDomain?: string; storefrontAccessToken?: string;
};
type VisitorConsentCollectedDetail = {                 // CustomEvent<...>.detail of document 'visitorConsentCollected'
  analyticsAllowed: boolean; marketingAllowed: boolean; preferencesAllowed: boolean; saleOfDataAllowed: boolean;
  firstPartyMarketingAllowed?: boolean; thirdPartyMarketingAllowed?: boolean;  // present in Hydrogen's type, absent from the doc example
};
type ShopifyCustomerPrivacy = {
  analyticsProcessingAllowed(): boolean; marketingAllowed(): boolean; preferencesProcessingAllowed(): boolean; saleOfDataAllowed(): boolean;
  currentVisitorConsent(): VisitorConsentValues;
  setTrackingConsent(consent: SetTrackingConsentInput, callback?: (data: { error: string } | undefined) => void): void | Promise<unknown>;
  shouldShowBanner(): boolean; saleOfDataRegion(): boolean; getRegion(): string; consentId(): unknown;
  getTrackingConsentMetafield(key: string): unknown;   // return type not documented
};
```

### Discrepancies and UNVERIFIED

- **Four consent shapes; keep them apart.**
  1. The `setTrackingConsent` input uses **booleans** with snake_case `sale_of_data`.
  2. `currentVisitorConsent()` returns the **strings** `'yes'`, `'no'` and `''`.
  3. The `visitorConsentCollected` `detail` uses `analyticsAllowed` and `preferencesAllowed`.
  4. The pixel sandbox `CustomerPrivacyData` uses `analyticsProcessingAllowed` and `preferencesProcessingAllowed`.
- **`country` and `province` keys on `setTrackingConsent`: UNVERIFIED.** No doc lists them. Legacy Hydrogen passes `country` and `locale` (`LanguageCode`) to `privacyBanner.loadBanner` and `showPreferences`, not to `setTrackingConsent` `[src@tag]`.
- **`userCanBeTracked`: UNVERIFIED.** It is not documented, and it is not in Shopify's own method list in the Hydrogen source. Do not implement it as a Shopify-compatible name.
- **`_tracking_consent` and `_cmp_a`: UNVERIFIED and not in current docs.** The cookie policy (updated 2026-11-20) names `_shopify_cmp` as the consent cookie. Shopify also forbids reading or writing its cookies directly.
- **`_shopify_y` and `_shopify_s`:** the docs say "Shopify will stop setting `shopify_y` and `shopify_s` cookies on April 30, 2026". They are replaced by the `uniqueToken` and `visitToken` tracking values. Sources: https://shopify.dev/changelog/posts/tracking-cookie-deprecation-hydrogen and https://shopify.dev/docs/storefronts/headless/legacy/hydrogen/migrate/cookies
- **`consentId()` return type: UNVERIFIED.**
- **`loadFeatures` versions differ.** The doc uses `version: '1.0'`, while the headless script path is `v0.2`. These are different versioning schemes; keep each as written.

---

## 5. Hydrogen

**Key discrepancy:** every item the brief named is **legacy Hydrogen, 2026-04 and earlier**: `Analytics.Provider`, `useAnalytics`, `useCustomerPrivacy`, `getShopAnalytics`, `useShopifyCookies`, `sendShopifyAnalytics` and hydrogen-react. In Hydrogen 2026-10, `/docs/api/hydrogen/2026-10/hooks/useanalytics` returns "Not supported in this version". The hydrogen-react docs say they are "for legacy Hydrogen, versions 2026-04 and earlier". Current Hydrogen uses `ShopifyScripts` and a browser analytics bus at `window.Shopify.analytics`. We must support both.

### 5a. Current Hydrogen 2026-10

#### Verified

| Name or field | Value | Source URL |
|---|---|---|
| Entry points | `@shopify/hydrogen` (core), `@shopify/hydrogen/react`, `@shopify/hydrogen/vue`, `@shopify/hydrogen/customer-account`, `@shopify/hydrogen/vite` `[doc]` | https://shopify.dev/docs/api/hydrogen/latest |
| `ShopifyScripts` props | `shop: ShopifyScriptsShop` (required). Optional: `account?: boolean`, `analytics?: ShopifyScriptsAnalyticsConfig`, `consent?: ConsentConfig`, `debug?: { standardEventsInspector?: boolean }`, `i18n?: ShopifyScriptsI18n`, `inbox?: boolean`, `navigate?: (url) => void \| Promise<void>`, `nonce?: string`, `routes?: ShopifyRouteTemplates`, `shopifyAnalytics?: boolean` (default `true`), `webMcp?: boolean` (default `true`) `[doc]` | https://shopify.dev/docs/api/hydrogen/latest/analytics/shopify-scripts |
| Core functions | `getShopifyScriptTags(opts)`, `renderShopifyScriptTags(opts): string[]` and `initializeShopifyScripts(opts): Promise<boolean \| void>` `[doc]` | same |
| `ConsentConfig` | `{ mode?: 'no-banner' } \| { mode: 'default-banner' } \| { mode: 'custom-banner'; setup: () => Promise<void> }`. In every mode, destinations receive events only while `analyticsProcessingAllowed()`. `[doc]` | same; https://shopify.dev/docs/storefronts/hydrogen/analytics |
| `ConsentPreferences` | `{ analytics: boolean; marketing: boolean; preferences: boolean; sale_of_data: boolean }`, all required. Map every provider choice to all four, and leave an unknown state pending. `[doc]` | same |
| Bus global | `window.Shopify.analytics`: "The analytics bus". There is no server-side dispatch. `[doc]` | same |
| `AnalyticsEvent` (import from `@shopify/hydrogen`) | `PAGE_VIEWED='page_viewed'`, `PRODUCT_VIEWED='product_viewed'`, `COLLECTION_VIEWED='collection_viewed'`, `CART_VIEWED='cart_viewed'`, `SEARCH_VIEWED='search_viewed'`, `CART_UPDATED='cart_updated'`, `PRODUCT_ADD_TO_CART='product_added_to_cart'`, `PRODUCT_REMOVED_FROM_CART='product_removed_from_cart'` `[doc]` | https://shopify.dev/docs/api/hydrogen/latest/analytics/analytics-event |
| Who publishes | The app publishes `PAGE_VIEWED` on load and on every client navigation, keyed by path plus search. `ShopifyScripts` does not publish it. The app also publishes product, collection, search and cart views. `trackCartAnalytics` / `useCartAnalytics` publish `cart_updated` and `product_added_to_cart` / `product_removed_from_cart` only after the server confirms a change. Do not publish those three yourself. `[doc]` | https://shopify.dev/docs/storefronts/hydrogen/analytics ; https://shopify.dev/docs/api/hydrogen/latest/analytics/cart-analytics |
| Required product fields | `id` (Product GID), `title`, `price`, `vendor`, `variantId` (ProductVariant GID), `variantTitle`, `quantity`. If one is missing, Shopify analytics skips the event, but your own destinations still receive it. `[doc]` | https://shopify.dev/docs/storefronts/hydrogen/analytics |
| `SEARCH_VIEWED` | Publish only for non-empty terms. `[doc]` | same |
| `CART_VIEWED` | Send `AnalyticsCart` or `cart: null`, never a partial cart. `[doc]` | same |
| Destinations | `addDestination({ name, setup({ subscribe, getConfig }) })`. When a destination is added, the bus replays up to 500 retained events. `setup` is not consent-gated. `[doc]` | same |
| `getTrackingValues()` | Reached through the second argument of the subscribe callback. Returns `{ uniqueToken, visitToken }`, or empty strings when tracking is not allowed. `[doc]` | same |
| What Hydrogen sends to Shopify by default | Shopify analytics is the only destination that ships by default. The script is `https://cdn.shopify.com/storefront/analytics/shopify.js` `[src@tag]`. Its requests go to `monorail-edge.shopifysvc.com` as `produce_batch` `[doc]`. `ShopifyScripts` fires a document event `shopify:page:view` for the performance script; destinations do not read it. `[doc]` | https://shopify.dev/docs/storefronts/hydrogen/analytics ; constants.ts at `@shopify/hydrogen@2026.10.4` |
| Channel | `analytics.channel: 'hydrogen' \| 'headless'`, default `hydrogen`. `headless` omits `storefrontId`. `[doc]` | https://shopify.dev/docs/api/hydrogen/latest/analytics/shopify-scripts |
| Privacy script loading | `ShopifyScripts` loads the Customer Privacy API in every mode, and the hosted banner only in `default-banner` mode. The script URLs are in section 4. Your CSP must allow `cdn.shopify.com`. `[doc]` + `[src@tag]` | same |

#### TypeScript shapes (2026-10)

```ts
type ShopifyScriptsShop = { myshopifyDomain: string; shopId: string /* numeric or Shop GID */; storefrontId: string /* "0" if none */ };
type ShopifyScriptsI18n = { country: ShopifyCountryCode; language: ShopifyLanguageCode; currency?: string; pathPrefix?: string };   // extends ShopifyLocale [src@tag]; i18n itself is optional on ShopifyScripts
type ShopifyScriptsAnalyticsConfig = { channel?: 'hydrogen' | 'headless'; customData?: Record<string, unknown> };
type ConsentConfig = { mode?: 'no-banner'; setup?: never } | { mode: 'default-banner'; setup?: never } | { mode: 'custom-banner'; setup: () => Promise<void> };
type ConsentPreferences = { analytics: boolean; marketing: boolean; preferences: boolean; sale_of_data: boolean };

type H26MoneyV2 = { amount: string /* decimal string, e.g. "19.99" */; currencyCode: string };
type H26ShopAnalytics = { channel: 'hydrogen'; shopId: string; storefrontId: string } | { channel: 'headless'; shopId: string; storefrontId?: never };
type BasePayload = { customData?: Record<string, unknown>; shop?: H26ShopAnalytics | null };
type UrlPayload = { url?: string };                            // the bus fills in window.location.href
type OtherData = Record<string, unknown>;                      // cart tracking adds eventTimestamp (ms)
type H26ProductPayload = { id: string; title: string; price: H26MoneyV2; vendor: string; variantId: string; variantTitle: string; quantity: number; sku?: string | null; productType?: string };
type AnalyticsCartLine = { id: string; quantity: number; merchandise: { id: string; title: string; price: { amount: string; currencyCode?: string }; sku?: string | null; product: { id: string; title: string; vendor: string; productType?: string; handle?: string } } };
type AnalyticsCart = { id: string; updatedAt: string; cost?: { subtotalAmount?: { currencyCode?: string }; totalAmount?: { currencyCode?: string } }; lines: { nodes?: AnalyticsCartLine[]; edges?: { node: AnalyticsCartLine }[] }; [key: string]: unknown };
type H26PayloadMap = {
  page_viewed: BasePayload & UrlPayload;
  product_viewed: BasePayload & UrlPayload & { products: Array<H26ProductPayload & OtherData> };
  collection_viewed: BasePayload & UrlPayload & { collection: { id: string; handle: string } };
  cart_viewed: BasePayload & UrlPayload & { cart: AnalyticsCart | null };
  search_viewed: BasePayload & UrlPayload & { searchTerm: string; searchResults?: unknown };
  cart_updated: BasePayload & OtherData & { cart: AnalyticsCart | null; prevCart: AnalyticsCart | null };
  product_added_to_cart: BasePayload & OtherData & { cart: AnalyticsCart | null; prevCart: AnalyticsCart | null; currentLine?: AnalyticsCartLine; prevLine?: AnalyticsCartLine };
  product_removed_from_cart: H26PayloadMap['product_added_to_cart'];
};
// new line → only currentLine; removed line → only prevLine; quantity change → both.

type StorefrontAnalyticsConfig = { shop: H26ShopAnalytics | null; consent: { mode?: ConsentConfig['mode'] }; customData?: Record<string, unknown> };
type AnalyticsTrackingValues = { uniqueToken: string; visitToken: string };
type StorefrontAnalytics = {                                    // window.Shopify.analytics   [src@tag types.ts]
  publish<E extends keyof H26PayloadMap>(event: E, payload?: H26PayloadMap[E]): void;
  addDestination(d: { name: string; setup(ctx: {
    subscribe<E extends keyof H26PayloadMap>(event: E, cb: (payload: H26PayloadMap[E], ctx: { getTrackingValues(): AnalyticsTrackingValues }) => void): () => void;
    getConfig(): StorefrontAnalyticsConfig;
  }): void | (() => void) | Promise<void | (() => void)> }): () => void;
  getConfig(): StorefrontAnalyticsConfig;
};
```

The payload, cart, consent and shop types above are copied from the source at the release tag `[src@tag]`, because the doc rendering drops `?` on nested fields. `ShopifyScriptsShop` and `ShopifyScriptsI18n` come from `packages/hydrogen/src/core/shopify-scripts/types.ts` and `core/i18n/types.ts` at the same tag. Sources: https://shopify.dev/docs/api/hydrogen/latest/analytics/analytics-event, https://shopify.dev/docs/storefronts/hydrogen/analytics, and `packages/hydrogen/src/core/analytics/types.ts` at `@shopify/hydrogen@2026.10.4` (https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.10.4/packages/hydrogen/src/core/analytics/types.ts).

### 5b. Legacy Hydrogen 2026-04 and hydrogen-react 2026-04

#### Verified

| Name or field | Value | Source URL |
|---|---|---|
| `Analytics.Provider` props | `cart: Promise<CartReturn\|null> \| CartReturn \| null` (required), `consent: Consent` (required), `shop: Promise<ShopAnalytics\|null> \| ShopAnalytics \| null` (required), `canTrack?: () => boolean` (defaults to `customerPrivacy.analyticsProcessingAllowed()`), `children?`, `customData?: Record<string, unknown>`. Deprecated: `cookieDomain`, `disableThrowOnError`. `[doc]` | https://shopify.dev/docs/api/hydrogen/2026-04/components/analytics/analytics-provider |
| `Consent` | `Partial<Pick<CustomerPrivacyApiProps, 'checkoutDomain' \| 'sameDomainForStorefrontApi' \| 'storefrontAccessToken' \| 'withPrivacyBanner' \| 'country'>> & { language?: LanguageCode }` `[doc]` | same |
| `useAnalytics()` returns | `canTrack`, `cart`, `customData`, `prevCart`, `publish`, `register(key) => { ready(): void }`, `shop`, `subscribe` `[doc]` | https://shopify.dev/docs/api/hydrogen/2026-04/hooks/useanalytics |
| Legacy events | `page_viewed`, `product_viewed`, `collection_viewed`, `cart_viewed`, `search_viewed`, `cart_updated`, `product_added_to_cart`, `product_removed_from_cart` and `` `custom_${string}` `` `[doc]` | same |
| `AnalyticsEvent` constants | Same keys as 2026-10, plus ``CUSTOM_EVENT: `custom_` `` `[src@tag]` | https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.4.9/packages/hydrogen/src/analytics-manager/events.ts |
| View components | `<Analytics.ProductView>`, `<Analytics.CollectionView>`, `<Analytics.CartView>`, `<Analytics.SearchView>`, `<Analytics.CustomView type="custom_...">` `[doc]` (named in examples) | https://shopify.dev/docs/api/hydrogen/2026-04/hooks/useanalytics |
| `useCustomerPrivacy(props)` | Props: `checkoutDomain`, `country?: CountryCode`, `locale?: LanguageCode`, `onReady?: () => void`, `onVisitorConsentCollected?: (c: VisitorConsentCollected) => void`, `sameDomainForStorefrontApi?`, `storefrontAccessToken`, `withPrivacyBanner?` (default `false`). Returns `{ customerPrivacy, privacyBanner }`. `[doc]` | https://shopify.dev/docs/api/hydrogen/2026-04/hooks/usecustomerprivacy |
| `getCustomerPrivacy()` / `getPrivacyBanner()` | Return `window.Shopify.customerPrivacy` once `setTrackingConsent` is a function, or `window.privacyBanner`; otherwise `null`. `[src@tag]` (the docs page returns a stub) | legacy `ShopifyCustomerPrivacy.tsx` at `@shopify/hydrogen@2026.4.9` |
| Headless override | Legacy Hydrogen wraps `setTrackingConsent` so that it adds `headlessStorefront: true`, `checkoutRootDomain`, `storefrontRootDomain` and `storefrontAccessToken`. `[src@tag]` | same |
| `getShopAnalytics({ storefront, publicStorefrontId })` | `=> Promise<ShopAnalytics \| null>` `[doc]` | https://shopify.dev/docs/api/hydrogen/2026-04/utilities/getshopanalytics |
| `useShopifyCookies(options?)` | `=> boolean`. Options: `checkoutDomain?`, `domain?`, `fetchTrackingValues?`, `hasUserConsent?`, `ignoreDeprecatedCookies?`, `storefrontAccessToken?`. Hydrogen's built-in analytics does not use it. `[doc]` | https://shopify.dev/docs/api/hydrogen-react/2026-04/hooks/useshopifycookies |
| `getShopifyCookies(cookieString)` | `=> { _shopify_y: string; _shopify_s: string }`. The docs suggest `getTrackingValues` instead. `[doc]` | https://shopify.dev/docs/api/hydrogen-react/2026-04/utilities/getshopifycookies |
| `sendShopifyAnalytics(event, shopDomain?)` | `=> Promise<void>`. The event is `ShopifyPageView \| ShopifyAddToCart`. Nothing is sent if `payload.hasUserConsent` is false. `[doc]` | https://shopify.dev/docs/api/hydrogen-react/2026-04/utilities/sendshopifyanalytics |
| hydrogen-react `AnalyticsEventName` | `PAGE_VIEW`, `ADD_TO_CART`, `PAGE_VIEW_2`, `COLLECTION_VIEW`, `PRODUCT_VIEW`, `SEARCH_VIEW`. Each value equals its key, for example `'PAGE_VIEW'`. `[src@tag]` | https://github.com/Shopify/hydrogen/blob/%40shopify/hydrogen%402026.4.9/packages/hydrogen-react/src/analytics-constants.ts |
| `ShopifySalesChannel` / `ShopifyAppId` | `hydrogen` and `headless`. App ids: `{ hydrogen: '6167201', headless: '12875497473' }` `[src@tag]` | same |
| `getClientBrowserParameters()` | `{ navigationApi, navigationType, path, referrer, search, title, uniqueToken, url, userAgent, visitToken }`, all strings. Empty on the server. `[doc]` | https://shopify.dev/docs/api/hydrogen-react/2026-04/utilities/getclientbrowserparameters |

#### TypeScript shapes (legacy 2026-04)

```ts
type LegacyShopAnalytics = { shopId: string; acceptedLanguage: LanguageCode; currency: CurrencyCode; hydrogenSubchannelId: string | '0' };
type LegacyProductPayload = { id: string; price: string /* string, not MoneyV2 */; productType: string; quantity: number; sku: string; title: string; variantId: string; variantTitle: string; vendor: string };
type LegacyBasePayload = { customData: Record<string, unknown>; shop: LegacyShopAnalytics | null };
type LegacyUrlPayload = { url: string };
type LegacyCartPayload = { cart: CartReturn | null; prevCart: CartReturn | null };   // CartReturn = Storefront API cart & { errors? }
type LegacyPayloadMap = {
  page_viewed: LegacyUrlPayload & LegacyBasePayload;
  product_viewed: { products: Array<LegacyProductPayload & Record<string, unknown>> } & LegacyUrlPayload & LegacyBasePayload;
  collection_viewed: { collection: { id: string; handle: string } } & LegacyUrlPayload & LegacyBasePayload;
  cart_viewed: LegacyCartPayload & LegacyUrlPayload & LegacyBasePayload;
  search_viewed: { searchTerm: string; searchResults: any } & LegacyUrlPayload & LegacyBasePayload;
  cart_updated: LegacyCartPayload & LegacyBasePayload & Record<string, unknown>;
  product_added_to_cart: { currentLine: CartLine | ComponentizableCartLine; prevLine: CartLine | ComponentizableCartLine } & LegacyCartPayload & LegacyBasePayload & Record<string, unknown>;
  product_removed_from_cart: LegacyPayloadMap['product_added_to_cart'];
  [custom: `custom_${string}`]: Record<string, unknown>;
};
type VisitorConsentCollected = { analyticsAllowed: boolean; firstPartyMarketingAllowed: boolean; marketingAllowed: boolean; preferencesAllowed: boolean; saleOfDataAllowed: boolean; thirdPartyMarketingAllowed: boolean };
type ShopifyAnalyticsProduct = { brand: string; category: string; name: string; price: string; productGid: string; quantity: number; sku: string; variantGid: string; variantName: string };
// sendShopifyAnalytics: event = { eventName: AnalyticsEventName.PAGE_VIEW, payload: ShopifyPageViewPayload } | { eventName: AnalyticsEventName.ADD_TO_CART, payload: ShopifyAddToCartPayload }
type ShopifyAddToCartPayload = { acceptedLanguage; analyticsAllowed: boolean; assetVersionId: string; cartId: string; currency; customerId: string; hasUserConsent: boolean; hydrogenSubchannelId: string; marketingAllowed: boolean; navigationApi: string; navigationType: string; path: string; products: ShopifyAnalyticsProduct[]; referrer: string; saleOfDataAllowed: boolean; search: string; shopId: string; shopifySalesChannel: 'hydrogen' | 'headless'; storefrontId: string; title: string; totalValue: number; uniqueToken: string; url: string; userAgent: string; visitToken: string };   // field list from the doc; optionality not stated
type ShopifyPageViewPayload = { acceptedLanguage; analyticsAllowed: boolean; assetVersionId: string; canonicalUrl: string; collectionHandle: string; collectionId: string; currency; customerId: string; hasUserConsent: boolean; hydrogenSubchannelId: string; marketingAllowed: boolean; navigationApi: string; navigationType: string; pageType: string; path: string; products: ShopifyAnalyticsProduct[]; referrer: string; resourceId: string; saleOfDataAllowed: boolean; search: string; searchString: string; shopId: string; shopifySalesChannel: 'hydrogen' | 'headless'; storefrontId: string; title: string; totalValue: number; uniqueToken: string; url: string; userAgent: string; visitToken: string };
```

### Discrepancies and UNVERIFIED

- **The brief's names are legacy.** `Analytics.Provider`, `useAnalytics`, `useCustomerPrivacy`, `getShopAnalytics`, `useShopifyCookies` and `sendShopifyAnalytics` exist only in 2026-04 and earlier. 2026-10 is the current version.
- **Constant naming.** The Hydrogen object is `AnalyticsEvent`; there is no `AnalyticsEventName` in Hydrogen. The add-to-cart key is **`PRODUCT_ADD_TO_CART`** (value `product_added_to_cart`), not `PRODUCT_ADDED_TO_CART`.
- **`AnalyticsEventName` is a different thing.** It is hydrogen-react's, with different members: `PAGE_VIEW`, `ADD_TO_CART` and so on.
- **`prevCustomData` does not exist.** The brief listed it in the `useAnalytics()` return value. The 2026-04 docs return `prevCart`, and there is no `prevCustomData`.
- **`CUSTOM_EVENT` exists only in legacy.** The 2026-10 `AnalyticsEvent` page lists no `CUSTOM_EVENT` and no `custom_*` events.
- **Hydrogen events vs Web Pixels events.** `search_viewed` and `cart_updated` are Hydrogen names; they are not Web Pixels events (the pixel event is `search_submitted`). Hydrogen product events carry a flat `products[]`, not `productVariant`.
- **Money and shop types differ across versions.**
  - Web Pixels `MoneyV2.amount` is a number.
  - Hydrogen 2026-10 `MoneyV2.amount` is a string.
  - Legacy `ProductPayload.price` is a string.
  - `ShopAnalytics` differs between legacy (`acceptedLanguage`, `currency`, `hydrogenSubchannelId`) and 2026-10 (`channel`, `storefrontId`).
- **`useCustomerPrivacy` has no `withPrivacyBanner` default in 2026-10.** In 2026-10 the hook does not exist, and `consent.mode` replaces it. 2026-10 consent config "accepts only the mode and, for custom banners, `setup()`. Don't pass `country` or `language`" (use `i18n`).
- **Mapping Hydrogen bus events to Web Pixels: UNVERIFIED.** The docs do not say how bus events map to Web Pixels standard events for app pixels on a Hydrogen storefront.
- **`getTrackingValues` signature in hydrogen-react 2026-04: UNVERIFIED.** Only the 2026-10 bus context form is documented.

---

## 6. Google Consent Mode v2

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| Command form | `gtag('consent', <consent_arg>, {<consent_params>})`, where `consent_arg` is `'default'` or `'update'` `[doc]` | https://developers.google.com/tag-platform/gtagjs/reference |
| `ad_storage` | `'granted' \| 'denied'`: advertising storage (cookies and device ids) `[doc]` | same |
| `ad_user_data` | `'granted' \| 'denied'`: sending user data to Google for advertising. New in v2. `[doc]` | same; https://developers.google.com/tag-platform/security/guides/consent |
| `ad_personalization` | `'granted' \| 'denied'`: personalized advertising. New in v2. `[doc]` | same |
| `analytics_storage` | `'granted' \| 'denied'`: analytics storage `[doc]` | same |
| `functionality_storage` | Storage for site or app functionality, for example language. `[doc]` (consent-types table) | https://developers.google.com/tag-platform/security/concepts/consent-mode |
| `personalization_storage` | Storage for personalization, for example video recommendations. `[doc]` | same |
| `security_storage` | Storage for security: authentication, fraud prevention. `[doc]` | same |
| `wait_for_update` | "any positive integer": milliseconds to wait for an update call. Set it in `default`. `[doc]` | https://developers.google.com/tag-platform/gtagjs/reference |
| `region` | An array of ISO 3166-2 codes in `default`, for example `'region': ['ES', 'US-AK']`. A default with no region applies to everyone else. The most specific region wins: `US-CA` beats `US`. `[doc]` | https://developers.google.com/tag-platform/security/guides/consent |
| `ads_data_redaction` | `gtag('set', 'ads_data_redaction', true)`. It works only while `ad_storage` is denied and `gtag('consent')` is used; it then redacts ad click ids. `[doc]` | same |
| `url_passthrough` | `gtag('set', 'url_passthrough', true)`, set before any `config`. It may append `gclid`, `dclid`, `gclsrc`, `_gl` and `wbraid` to same-domain links. `[doc]` | same |
| Order | Call `default` on every page before any `config` or `event`. Call `update` on the page where the user acts, well before unload. Consent mode does not save choices; you must persist them. `[doc]` | same |
| dataLayer form | `window.dataLayer = window.dataLayer \|\| []; function gtag(){dataLayer.push(arguments);}`. Each consent command is pushed as an `arguments` object `['consent','default',{...}]`. `[doc]` | same |
| GTM | Use the template APIs `setDefaultConsentState` and `updateConsentState`, and `gtagSet` for `ads_data_redaction` and `url_passthrough`. "Don't use gtag('consent','update',...) methods instead of updateConsentState." `[doc]` | same |
| Signals sent | The `gcd` parameter encodes consent and is always sent to Google services. `[doc]` | https://developers.google.com/tag-platform/security/concepts/consent-mode |

### TypeScript shapes

```ts
type ConsentState = 'granted' | 'denied';
type GoogleConsentParams = {
  ad_storage?: ConsentState; ad_user_data?: ConsentState; ad_personalization?: ConsentState; analytics_storage?: ConsentState;
  functionality_storage?: ConsentState; personalization_storage?: ConsentState; security_storage?: ConsentState;
  wait_for_update?: number;   // 'default' only
  region?: string[];          // 'default' only, ISO 3166-2 e.g. 'US-CA'
};
// gtag('consent', 'default' | 'update', params); gtag('set', 'ads_data_redaction', true); gtag('set', 'url_passthrough', true);
// dataLayer entry = the Arguments object of the gtag call (not a plain object).
```

### Discrepancies and UNVERIFIED

- **The three extra storage types.** The gtag.js reference table lists only `ad_storage`, `ad_user_data`, `ad_personalization`, `analytics_storage` and `wait_for_update`. `functionality_storage`, `personalization_storage` and `security_storage` appear only in the consent-mode concepts table, and that table gives no allowed values. Using `'granted' | 'denied'` for them is by analogy: UNVERIFIED on the reference page.
- **`region` is missing from the reference table.** The guide documents it.

---

## 7. Click ids

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| `gclid` | A URL parameter added by Google Ads auto-tagging `[doc]` | https://support.google.com/google-ads/answer/9744275 |
| `gbraid` | "present when a user clicks on an ad on the web and is directed to your iOS app" `[doc]` | https://developers.google.com/google-ads/api/docs/conversions/upload-clicks |
| `wbraid` | "present when a user clicks on an ad in an iOS app and is directed to your webpage". Precedence is gclid, then wbraid, then gbraid. `[doc]` | same |
| Google cookies | First-party, "set from partner domain", 90 days each: `_gcl_aw`, `_gcl_gb`, `_gcl_au`, `_gcl_dc`, `_gcl_gs`, `_gcl_ag`, `_gcl_gf` (Google Flights), `_gcl_ha` (Google Hotel Ads), `_gac_gb_`, `FPGCLAW`, `FPGCLGB`, `FPGCLGS`, `FPGCLDC`, `FPGSID`. Google-domain, 90 days: `GCL_AW_P`, `GCL_AU_P`, `GCL_DC_P`. `[doc]` | https://business.safety.google/adscookies/ |
| `fbclid` / `_fbc` / `fbc` | `fb.<subdomainIndex>.<creationTimeMs>.<fbclid>`. `version` is always `fb`. `subdomainIndex` is `com`=0, `example.com`=1, `www.example.com`=2; use 1 when generated on a server without the cookie. `creationTime` is Unix ms when `_fbc` was saved, or when the fbclid was first seen. Example: `fb.1.1554763741205.IwAR2F4-…` `[doc]` | https://developers.facebook.com/docs/marketing-api/conversions-api/parameters/fbp-and-fbc/ (redirects to https://developers.facebook.com/documentation/ads-commerce/conversions-api/parameters/fbp-and-fbc) |
| `_fbp` / `fbp` | `fb.<subdomainIndex>.<creationTimeMs>.<randomnumber>`. Example: `fb.1.1596403881668.1116446470` `[doc]` | same |
| `ttclid` | A URL parameter appended to the landing page on a TikTok ad click. Its valid period equals the CTA window. Events API field `ttclid` (web only). `[doc]` | https://business-api.tiktok.com/portal/docs/parameters/v1.3 |
| TikTok cookies | `ttclid` (first-party, your domain, 13 months), `_ttp` (first-party, 13 months), `ttcsid_`/`ttcsid_<pixel code>` `[doc]` | https://ads.tiktok.com/resources/help/article/using-cookies-with-tiktok-pixel |
| ttclid format | "Correctly formatted strings should start with 'E.C.P'" `[hl]` | https://ads.tiktok.com/resources/help/article/tiktok-mparticle-eapi-implementation-guide |
| `epik` (Pinterest) | The `&epik=` query parameter. The `_epik` cookie is set "when a person visits a page from a Pinterest ad". CAPI `click_id`: prefer the `_epik` cookie over `&epik=`. `[doc]` for the cookie; `[hl]` for `&epik=` | https://help.pinterest.com/en/business/article/pinterest-tag-parameters-and-cookies ; https://developers.pinterest.com/docs/track-conversions/track-conversions-in-the-api/ |
| `ScCid` (Snapchat) | "the query parameter, `&ScCid=` is appended to the outgoing URL". CAPI field `sc_click_id`, not hashed. `[hl]` + `[doc]` | https://developers.snap.com/marketing-api/Conversions-API/Introduction ; https://developers.snap.com/marketing-api/Conversions-API/Parameters |
| `msclkid` (Microsoft) | Auto-tagging appends a unique click id (MSCLKID) to the landing URL `[doc]`. The UET IMG example uses `msclkid=…` and a **suggested** cookie name `_uetmsclkid` `[hl]` | https://help.ads.microsoft.com/apex/index/3/en/60000 ; https://help.ads.microsoft.com/apex/index/3/en/60122 |
| `twclid` (X) | "parsed out of the query string parameter twclid". Conversion API identifier `twclid`. `[doc]` | https://docs.x.com/x-ads-api/measurement/web-conversions |
| `rdt_cid` (Reddit) | Appended to the landing URL on an ad click. Maps to CAPI `data.events[].click_id`. `[doc]` | https://ads-api.reddit.com/docs/v4/guides/programs/capi/click-id-persistence |
| AppLovin (Axon) | "two tracking parameters— **aleid** and **alart** —are automatically appended to your destination URL". "aleid and alart are query parameters that AppLovin adds to website URLs after a user clicks an AppLovin ad." The AppLovin Pixel stores them in the cookies `_axeid` (from `aleid`) and `_axart` (from `alart`). Without the pixel, AppLovin recommends a server-set HTTP cookie with those names and a one-year expiry. CAPI fields: `user_data.aleid`, `user_data.alart`, and `user_data.axwrt` (the pixel's `_axwrt` cookie). At least one of `client_id`, `axwrt`, `alart`, `user_id`, `email`, `phone` is required. `[doc]` | https://support.applovin.com/en/growth/promoting-your-websites/track-and-optimize/validate-your-pixel ; https://support.applovin.com/en/growth/promoting-your-websites/api/conversion-api |

### TypeScript shapes

```ts
type ClickIdParam = 'gclid' | 'gbraid' | 'wbraid' | 'fbclid' | 'ttclid' | 'epik' | 'ScCid' | 'msclkid' | 'twclid' | 'rdt_cid' | 'aleid' | 'alart';
type Fbc = `fb.${0 | 1 | 2 | number}.${number}.${string}`;   // fb.<subdomainIndex>.<creationTimeMs>.<fbclid>
type Fbp = `fb.${0 | 1 | 2 | number}.${number}.${number}`;   // fb.<subdomainIndex>.<creationTimeMs>.<random>
```

### Discrepancies and UNVERIFIED

- **Meta `subdomainIndex` is not always `1`.** The brief wrote `fb.1.<creationTimeMs>.<fbclid>`. The index depends on the cookie domain (0, 1 or 2). Use `1` only when you generate the value on a server without the cookie.
- **Google `_gcl_*` value formats: UNVERIFIED.** The docs do not say which `_gcl_*` cookie holds which click id or what the value format is. Do not parse `_gcl_aw` and its siblings.
- **Snapchat click cookie `_scclid`: UNVERIFIED.** `_scid` is Snap's pixel cookie (`sc_cookie1`), **not** the click id.
- **X `_twclid` cookie: UNVERIFIED.** The X docs say only "store alongside" or "local storage".
- **Reddit `_rdt_cid`:** it appears only in an advertiser-side code sample (`document.cookie = \`_rdt_cid=${clickId}…\``). It is a suggestion, not a Reddit-set cookie.
- **Microsoft `_uetmsclkid`:** a "Suggested cookie name". The same sample reads `getParam("_uetmsclkid ")`, which looks like a doc typo for `msclkid`.
- **AppLovin click id: documented.** The real parameter names are **`aleid`** and **`alart`**, stored as `_axeid` and `_axart`. The docs do not explain how `alart` differs from `aleid`; send both.
- **Case:** Snapchat's parameter is case-sensitive as documented (`ScCid`). Match it case-insensitively when reading, but write it exactly.

---

## 8. Global Privacy Control and Shopify's regions

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| `Sec-GPC` header | ABNF `Sec-GPC-field-value = "1"`. A UA sends exactly `1`, or no header. A server MUST ignore any value other than exactly `"1"`. If there are several headers, any `"1"` counts as one. Intermediaries MUST NOT remove `Sec-GPC: 1`. `[doc]` | https://www.w3.org/TR/2026/WD-gpc-20260924/ |
| `navigator.globalPrivacyControl` | WebIDL `interface mixin GlobalPrivacyControl { readonly attribute boolean globalPrivacyControl; }`, included in `Navigator` and `WorkerNavigator`. `false` if no header would be sent, `true` otherwise. `[doc]` | same |
| `/.well-known/gpc.json` | `{ "gpc": boolean, "lastUpdate": "YYYY-MM-DD" }`, served as `application/json` `[doc]` | same |
| Shopify GPC handling | It is honored automatically in regions configured for data sale opt-out. It sets `sale_of_data` to false. `[doc]` | https://shopify.dev/docs/api/customer-privacy |
| Shopify GPC scope | "When the GPC header is present, it activates opting out of data sale or sharing or targeted advertising by Shopify and third parties for visitors in regions where you use a data sharing opt-out page." `[doc]` | https://help.shopify.com/en/manual/privacy-and-security/privacy/customer-privacy-settings/privacy-settings |
| Opt-in (banner) regions, automated | "we will automatically configure your cookie banner for visitors in the **UK and EEA** regions, if you have active markets in these regions." `[doc]` | same |
| "Europe" in the privacy-policy Liquid variable | `selling_to_europe`: "the European Economic Area (EEA), the United Kingdom (UK), or Switzerland" `[doc]` | same |
| Opt-out regions | The data sharing opt-out page shows in configured regions, "which is usually US states". Automated settings follow "Shopify's latest recommendations for regions". `[doc]` | https://shopify.dev/docs/api/customer-privacy ; help page above |
| States named by Shopify (Audiences page) | "CCPA [California] … including but not limited to Virginia, Colorado, Oregon, Connecticut, Texas and Utah" `[doc]` | https://help.shopify.com/en/manual/promoting-marketing/shopify-audiences/data-and-privacy/state-privacy-law-compliance |

### TypeScript shapes

```ts
declare global { interface Navigator { readonly globalPrivacyControl?: boolean } interface WorkerNavigator { readonly globalPrivacyControl?: boolean } }
const gpcHeaderOn = (h: Headers) => h.get('Sec-GPC')?.split(',').some(v => v.trim() === '1') ?? false;
```

### Discrepancies and UNVERIFIED

- **Shopify's list of US opt-out states: UNVERIFIED.** Shopify does not publish it. The opt-out regions are merchant-configured or follow Shopify's unpublished "latest recommendations". The Audiences page names California, Virginia, Colorado, Oregon, Connecticut, Texas and Utah, "not limited to". That is a privacy-law list for one product, **not** the opt-out region set. Do not hard-code a list as "Shopify's". Make the state list configuration, and read `saleOfDataRegion()` and `shouldShowBanner()` at runtime where the Shopify API is present.
- **Switzerland.** The brief listed opt-in regions as EEA, UK and Switzerland. Shopify's automated banner docs say only **"UK and EEA"**. Switzerland appears only in the `selling_to_europe` privacy-policy variable. Whether the automated banner covers Switzerland is UNVERIFIED.
- **The EEA country list: UNVERIFIED here.** Shopify's docs do not list the countries. Take the membership list from an official EU source when you implement the region rules.
- **GPC `navigator` property:** the spec defines it as non-optional `boolean`. Browsers that do not implement GPC leave it `undefined`, hence the `?` above.

---

## 9. GA4 ecommerce event names and the mapping tables

- **Mapping tables:** Shopify event to Archway core event, Hydrogen 2026-10 bus event to core, and core event to GA4 are in [mapping.md](mapping.md). They are derived from sections 1 to 5 above.
- **GA4 recommended event names: verified 2026-12-06** against `https://developers.google.com/analytics/devguides/collection/ga4/reference/events` (the HTML page was fetched and searched for each name). Found as listed: `view_item`, `view_item_list`, `select_item`, `add_to_cart`, `remove_from_cart`, `add_to_wishlist`, `view_cart`, `begin_checkout`, `add_shipping_info`, `add_payment_info`, `purchase`, `refund`, `sign_up`, `login`, `generate_lead`, `search`, `select_promotion`, `view_promotion`. The page also uses `transaction_id`, `currency`, `value`, and the item fields `item_id`, `item_name`, `price`, `quantity`. This is a text match on the page, not a read of each parameter table.
- **GA4 names: UNVERIFIED.** `page_view`, `file_download`, `form_submit`, `video_start`, `video_progress` and `video_complete` are not on that page. They are GA4 enhanced-measurement events, documented elsewhere, and this pass did not read that page. `packages/pixel/src/ga4.ts` uses them. Re-check them before a release that depends on GA4 output. The GA4 module is optional and nothing else in the packages imports it.

---

## 10. Consent and subscribers (decision recorded 2026-12-06, review H2)

### Verified

| Name or field | Value | Source URL |
|---|---|---|
| When a web pixel's callbacks run | "In regions where customers must consent to tracking, app extension callbacks are executed only after consent is given. All previously-registered events are then replayed, to capture any events that already occurred on the page. In regions where tracking is enabled by default and customers can opt out, the callbacks are executed as events are registered until the user opts out." `[doc]` | https://shopify.dev/docs/apps/build/marketing/pixels |
| `analytics.subscribe` and consent | Web pixel extensions "honor the consent signals chosen by the customer" (same page). `init.customerPrivacy` gives the status at start and `customerPrivacy.subscribe('visitorConsentCollected', ...)` gives later changes. `[hl]` | https://shopify.dev/docs/api/web-pixels-api/pixel-privacy |

### Decision

An Archway subscriber is code on the merchant's page, but its callback is a data path to third parties (a GTM tag, an ad pixel). So the default follows Shopify's rule above, with one deliberate difference noted below.

- **Unknown answer (an opt-in region before the banner is answered, or the CMP script not loaded yet).** Subscribers hear nothing. The core keeps the events in memory, up to `maxQueue` (200).
- **Analytics allowed.** Held events are replayed to subscribers once, in order, then each event is delivered as it happens. This is Shopify's "previously-registered events are replayed".
- **Analytics refused or withdrawn.** Subscribers hear nothing. Held events are discarded, never replayed. This is Shopify's "until the user opts out".
- **Opt-out regions.** The answer is already "allowed", so events are delivered as they happen.
- **Consent-exempt subscribers.** `pixel.subscribe(name, fn, { consentExempt: true })` and `analytics.subscribe(name, fn, { consentExempt: true })` hear every event at once. This is not part of Shopify's API. It is for code that sends nothing off the page, or that applies its own gate. The custom-pixel host is registered this way, because it applies each pixel's declared purposes itself (section 3), and a pixel that declares none must still run.
- **The category is `analytics`.** A pixel that needs marketing or preferences should be started through `runCustomPixel` with its `permissions`, which is stricter.
- **Applies to** the core `pixel.subscribe`, `ArchwayPixelShopify.analytics.subscribe` and `ga4DataLayer`. The Hydrogen bus and the custom-pixel host already gated.

Difference from Shopify: an event that `analytics.publish` could not turn into a core event (a server-only name, or data the translation refuses) is delivered to gated subscribers only while analytics is allowed, and is not replayed later. It never reaches the collector either.

---

## Differences from the Archway engine prototype

The comparison baseline is the earlier prototype pixel type definitions (read only). In this list, "docs" means the shapes in sections 1 to 3. "Required" means the field is always present in both the doc pages and the published `.d.ts` (it may still be `null` where shown).

**Missing events**
1. `STANDARD_EVENTS` has 13 events. It lacks `alert_displayed` and `ui_extension_errored`, and `EventData` lacks both of their data shapes.

**Envelope**
2. `PixelEvent` lacks `seq: number` and `type: 'standard'`.
3. `CustomEvent` lacks `seq: number` and `type: 'custom'`, and `customData` should be `Record<string, unknown> | null`, not `unknown` `[npm]`. Take `name` as received (section 2).

**`PixelContext`**
4. `document`: `location` should be the full `Location`, and all nine fields are required (`hash`, `host`, `hostname`, `href`, `origin`, `pathname`, `port`, `protocol`, `search`). The prototype makes `hash`, `host` and `origin` optional and lacks `hostname`, `port` and `protocol`. `document.characterSet` is missing.
5. `navigator`: `languages` should be a required `ReadonlyArray<string>`, and `cookieEnabled` should be required.
6. `window` should be required, with all of its fields required. The prototype lacks `location`, `origin`, `outerHeight`, `outerWidth`, `pageXOffset`, `pageYOffset`, `screenX`, `screenY`, `scrollX` and `scrollY`.

**Money, image and product**
7. `Money` matches `MoneyV2` (`amount: number`). Only the name differs.
8. `Image.src` should be `string | null`.
9. `Product`:
   - `id` should be `string | null`.
   - `vendor` should be a required `string`, not optional.
   - `type` and `url` should be required `string | null`.
   - It lacks `untranslatedTitle: string | null`.
10. `ProductVariant`:
    - `id` and `title` should be `string | null`.
    - `sku`, `image` and `untranslatedTitle` are required in the docs (nullable), not optional.
    - `untranslatedTitle` should be `string | null`.

**Cart**
11. `Cart`: `id` should be required `string | null`. It lacks `attributes: Attribute[]`.

**Checkout line items**
12. `CheckoutLineItem`:
    - `id` should be `string | null`, and `title` should be `string | null`.
    - `discountAllocations` should be a required `DiscountAllocation[]`.
    - It lacks `finalLinePrice`, `lineComponents`, `properties` and `sellingPlanAllocation`.

**Checkout**
13. `Checkout`, fields with the wrong type:
    - `token` should be `string | null`, not optional.
    - `currencyCode` should be `string | null`.
    - `subtotalPrice` and `totalPrice` should be `MoneyV2 | null`.
    - `totalTax` should be a **required** `MoneyV2`.
    - `shippingLine` is `ShippingRate | null = { price }` only. **There is no `title` field.**
    - `discountApplications` should be a required `DiscountApplication[]`.
    - `email` and `phone` should be required (`string | null`).
    - `shippingAddress` and `billingAddress` should be `MailingAddress | null`, not `Record<string, unknown>`.
    - In `order`, `id` should be `string | null` (null before `checkout_completed`), and `customer` should be `OrderCustomer | null` with `id` and `isFirstOrder` both nullable.
    - `transactions` should be a required `Transaction[]` with `gateway: string` (required) and `paymentMethod: { name; type }`.
14. `Checkout` lacks these fields: `attributes`, `buyerAcceptsEmailMarketing`, `buyerAcceptsSmsMarketing`, `delivery`, `discountsAmount`, `localization` and `smsMarketingPhone`.

**Event data**
15. `EventData.page_viewed` as `Record<string, never>` matches "no additional data". `collection_viewed`, `search_submitted`, `product_added_to_cart`, `product_removed_from_cart`, `cart_viewed` and the checkout events match the docs at the top level.

**Not modelled**
16. `init` (`RegisterInitData`: `cart` and `customer` as `Partial<...> | null`, `purchasingCompany`, `shop`), `init.customerPrivacy`, `customerPrivacy.subscribe('visitorConsentCollected')` and the DOM-event envelope (`type: 'dom'`, no `context`).

**Consent on the wire**
17. `WireBatch.consent: { analytics: true }` is Archway's own field, not a Shopify shape. If it is meant to mirror Shopify, it should carry all four purposes. Use the pixel's `CustomerPrivacyData` names (`analyticsProcessingAllowed`, `marketingAllowed`, `preferencesProcessingAllowed`, `saleOfDataAllowed`) or the `setTrackingConsent` keys (`analytics`, `marketing`, `preferences`, `sale_of_data`). Pick one, document it, and do not mix it with the `visitorConsentCollected` names (`analyticsAllowed` and so on).
