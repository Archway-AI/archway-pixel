// Shopify's customer-event shapes (the Web Pixels API), written out from docs/compat.md sections 1 to 3 (verified 2026-12-06). Types only: nothing here ships as code.
// Every field is required unless its type says `| null`, as in the docs. `MoneyV2.amount` is a number in Web Pixels; a string is also accepted on input
// because Hydrogen 2026-10 sends decimal strings (compat.md section 5).

export type MoneyV2 = { amount: number | string; currencyCode: string };
export type Image = { src: string | null };
export type Product = { id: string | null; title: string; type: string | null; untranslatedTitle: string | null; url: string | null; vendor: string };
export type ProductVariant = { id: string | null; image: Image | null; price: MoneyV2; product: Product; sku: string | null; title: string | null; untranslatedTitle: string | null };
export type Attribute = { key: string; value: string };
export type Property = { key: string; value: string };
export type CartLine = { cost: { totalAmount: MoneyV2 }; merchandise: ProductVariant; quantity: number };
export type Cart = { attributes: Attribute[]; cost: { totalAmount: MoneyV2 }; id: string | null; lines: CartLine[]; totalQuantity: number };
export type Collection = { id: string; productVariants: ProductVariant[]; title: string };
export type SearchResult = { productVariants: ProductVariant[]; query: string };

export type MailingAddress = {
  address1: string | null; address2: string | null; city: string | null; country: string | null; countryCode: string | null; firstName: string | null; lastName: string | null;
  phone: string | null; province: string | null; provinceCode: string | null; zip: string | null;
};
export type DiscountApplication = { allocationMethod: string; targetSelection: string; targetType: string; title: string; type: string; value: MoneyV2 | { percentage: number } };
export type DiscountAllocation = { amount: MoneyV2; discountApplication: DiscountApplication };
export type SellingPlanAllocation = { sellingPlan: { id: string; name: string } };
export type CheckoutLineItemComponent = {
  discountAllocations: DiscountAllocation[]; finalLinePrice: MoneyV2; id: string | null; properties: Property[]; quantity: number; sellingPlanAllocation: SellingPlanAllocation | null;
  title: string | null; variant: ProductVariant | null;
};
export type CheckoutLineItem = CheckoutLineItemComponent & { lineComponents: CheckoutLineItemComponent[] };
export type DeliveryOption = { cost: MoneyV2 | null; costAfterDiscounts: MoneyV2 | null; description: string | null; handle: string; targetLineItems: string[]; title: string | null; type: string };
export type Transaction = { amount: MoneyV2; gateway: string; paymentMethod: { name: string; type: string } };
export type OrderCustomer = { id: string | null; isFirstOrder: boolean | null };
export type Checkout = {
  attributes: Attribute[]; billingAddress: MailingAddress | null; buyerAcceptsEmailMarketing: boolean; buyerAcceptsSmsMarketing: boolean; currencyCode: string | null;
  delivery: { selectedDeliveryOptions: DeliveryOption[] } | null; discountApplications: DiscountApplication[]; discountsAmount: MoneyV2 | null; email: string | null;
  lineItems: CheckoutLineItem[];
  localization: { country: { isoCode: string | null }; language: { isoCode: string }; market: { handle: string | null; id: string | null } };
  order: { customer: OrderCustomer | null; id: string | null } | null; phone: string | null; shippingAddress: MailingAddress | null; shippingLine: { price: MoneyV2 } | null;
  smsMarketingPhone: string | null; subtotalPrice: MoneyV2 | null; token: string | null; totalPrice: MoneyV2 | null; totalTax: MoneyV2; transactions: Transaction[];
};
export type AlertDisplayedType = "CHECKOUT_ERROR" | "CONTACT_ERROR" | "DELIVERY_ERROR" | "DISCOUNT_ERROR" | "INPUT_INVALID" | "INPUT_REQUIRED" | "INVENTORY_ERROR" | "MERCHANDISE_ERROR" | "PAYMENT_ERROR";
export type AlertDisplayed = { message: string; target: string; type: AlertDisplayedType; value: string | null };
export type UiExtensionError = {
  apiVersion: string; appId: string; appName: string; appVersion: string; extensionName: string; extensionTarget: string; message: string; placementReference: string | null;
  trace: string; type: "EXTENSION_USAGE_ERROR";
};

/** `data` of each of the 15 standard events (compat.md section 1). */
export type StandardEventDataMap = {
  page_viewed: Record<string, never>;
  product_viewed: { productVariant: ProductVariant };
  collection_viewed: { collection: Collection };
  search_submitted: { searchResult: SearchResult };
  product_added_to_cart: { cartLine: CartLine | null };
  product_removed_from_cart: { cartLine: CartLine | null };
  cart_viewed: { cart: Cart | null };
  checkout_started: { checkout: Checkout };
  checkout_contact_info_submitted: { checkout: Checkout };
  checkout_address_info_submitted: { checkout: Checkout };
  checkout_shipping_info_submitted: { checkout: Checkout };
  payment_info_submitted: { checkout: Checkout };
  checkout_completed: { checkout: Checkout };
  alert_displayed: { alert: AlertDisplayed };
  ui_extension_errored: { error: UiExtensionError };
};
export type StandardEventName = keyof StandardEventDataMap;

type Location = { hash: string; host: string; hostname: string; href: string; origin: string; pathname: string; port: string; protocol: string; search: string };
export type PixelContext = {
  document: { characterSet: string; location: Location; referrer: string; title: string };
  navigator: { cookieEnabled: boolean; language: string; languages: ReadonlyArray<string>; userAgent: string };
  window: {
    innerHeight: number; innerWidth: number; location: Location; origin: string; outerHeight: number; outerWidth: number; pageXOffset: number; pageYOffset: number;
    screen: { height: number; width: number }; screenX: number; screenY: number; scrollX: number; scrollY: number;
  };
};

/** What a subscriber to a standard event receives (compat.md section 2). */
export type ShopifyStandardEvent<N extends StandardEventName = StandardEventName> = {
  [K in N]: { clientId: string; context: PixelContext; data: StandardEventDataMap[K]; id: string; name: K; seq: number; timestamp: string; type: "standard" };
}[N];
/** A custom event: `{ id, clientId, name, timestamp, context, customData }`. Its `seq` and `type` are UNVERIFIED in compat.md, so they are not set. */
export type ShopifyCustomEvent = { id: string; clientId: string; name: string; timestamp: string; context: PixelContext; customData: unknown };
export type ShopifyEvent = ShopifyStandardEvent | ShopifyCustomEvent;

export type CustomerPrivacyData = { analyticsProcessingAllowed: boolean; marketingAllowed: boolean; preferencesProcessingAllowed: boolean; saleOfDataAllowed: boolean };
export type PixelInit = {
  context: PixelContext; customerPrivacy: CustomerPrivacyData;
  data: { cart: Cart | null; customer: unknown; purchasingCompany: unknown; shop: { countryCode: string; myshopifyDomain: string; name: string; paymentSettings: { currencyCode: string }; storefrontUrl: string | null } };
};
export type BrowserStorage = {
  clear(): Promise<void>; getItem(key: string): Promise<string | null>; key(index: number): Promise<string | null>; length(): Promise<number>; removeItem(key: string): Promise<void>;
  setItem(key: string, value: unknown): Promise<void>;
};
export type PixelBrowser = {
  cookie: { get(name?: string): Promise<string>; set(cookieOrName: string, value?: string): Promise<string> };
  localStorage: BrowserStorage; sessionStorage: BrowserStorage;
  /** Deprecated by Shopify: use `fetch(url, { keepalive: true })`. */
  sendBeacon(url: string, body?: string): Promise<boolean>;
};
