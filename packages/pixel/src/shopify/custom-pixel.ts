// A host for Shopify-style custom pixels: code written against the globals `analytics`, `init`, `browser` and `settings` (and `api`, which holds them with
// `customerPrivacy`), as in Shopify's custom-pixel editor and the GTM and ad-platform tutorials (docs/compat.md section 3).
//
// THIS IS NOT A SANDBOX. Shopify runs a custom pixel in a sandboxed iframe (and an app pixel in a Web Worker). Here the code runs on the page, with the page's
// full access: it can read the DOM and every cookie. Run only code you trust. A sandboxed host is a later step. A source string needs `unsafe-eval` in the
// page's Content-Security-Policy; pass a function instead to avoid that.
//
// The permission model is Shopify's: a pixel declares the purposes it needs (analytics, marketing, preferences, and whether it sells data). The pixel's code starts,
// and its subscribers hear events, only while the visitor allows every purpose it declares. With no purpose declared the pixel is "strictly necessary" and always runs.
import type { ConsentCategories, ConsentSnapshot } from "../consent.ts";
import { eventKeys } from "./analytics.ts";
import type { ShopifyAnalytics } from "./analytics.ts";
import type { CustomerPrivacyData, PixelBrowser, PixelInit, ShopifyCustomEvent, ShopifyEvent, ShopifyStandardEvent, StandardEventName } from "./types.ts";
import { pixelContext } from "./context.ts";

/** Shopify's `[customer_privacy]`. Defaults are an app pixel's (compat.md section 3): analytics and marketing required, preferences not, data sale "enabled". */
export type Permissions = { analytics?: boolean; marketing?: boolean; preferences?: boolean; saleOfData?: "enabled" | "disabled" | "ldu" };
type Callback = (event: never) => void;
export type CustomPixelApi = {
  analytics: { subscribe(name: string, callback: (event: ShopifyEvent) => void): Promise<undefined> };
  browser: PixelBrowser;
  init: PixelInit;
  settings: Record<string, unknown>;
  customerPrivacy: { subscribe(name: "visitorConsentCollected", callback: (event: { customerPrivacy: CustomerPrivacyData }) => void): Promise<undefined> };
};
export type CustomPixelOptions = {
  analytics: ShopifyAnalytics;
  permissions?: Permissions;
  /** Custom pixels have none in Shopify; an app pixel's `settings`. Default `{}`. */
  settings?: Record<string, unknown>;
  /** Overrides parts of the default `init` (the shop, the cart and the customer are not known to the pixel). */
  init?: Partial<PixelInit>;
  browser?: PixelBrowser;
  window?: Window;
};
export type CustomPixelHandle = { readonly running: boolean; stop(): void };

const privacy = (c: ConsentSnapshot): CustomerPrivacyData => ({
  analyticsProcessingAllowed: c.categories.analytics, marketingAllowed: c.categories.marketing, preferencesProcessingAllowed: c.categories.preferences, saleOfDataAllowed: c.categories.saleOfData && !c.gpc,
});

/** True when the visitor's answer covers every purpose the pixel declares. */
export function permitted(consent: ConsentSnapshot, p: Permissions = {}): boolean {
  const need: [boolean, keyof ConsentCategories][] = [[p.analytics ?? true, "analytics"], [p.marketing ?? true, "marketing"], [p.preferences ?? false, "preferences"], [(p.saleOfData ?? "enabled") === "enabled", "saleOfData"]];
  const required = need.filter(([on]) => on).map(([, k]) => k);
  const c = privacy(consent);
  const allowed = { analytics: c.analyticsProcessingAllowed, marketing: c.marketingAllowed, preferences: c.preferencesProcessingAllowed, saleOfData: c.saleOfDataAllowed };
  return required.length === 0 || (consent.decided && required.every((k) => allowed[k]));
}

/** `browser` as Shopify documents it, over this page's cookie and storage. */
export function pageBrowser(win: Window = window): PixelBrowser {
  const store = (s: Storage): PixelBrowser["localStorage"] => ({
    clear: async () => s.clear(), getItem: async (k) => s.getItem(k), key: async (i) => s.key(i), length: async () => s.length, removeItem: async (k) => s.removeItem(k), setItem: async (k, v) => s.setItem(k, String(v)),
  });
  return {
    cookie: {
      get: async (name) => (name === undefined ? win.document.cookie : (win.document.cookie.split("; ").find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "")),
      set: async (cookieOrName, value) => { win.document.cookie = value === undefined ? cookieOrName : `${cookieOrName}=${value}`; return win.document.cookie; },
    },
    localStorage: store(win.localStorage), sessionStorage: store(win.sessionStorage),
    sendBeacon: async (url, body) => win.navigator.sendBeacon(url, body),
  };
}

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...args: string[]) => (...a: unknown[]) => Promise<unknown>;

export function runCustomPixel(pixel: string | ((api: CustomPixelApi) => unknown), o: CustomPixelOptions): CustomPixelHandle {
  const win = o.window ?? window;
  const subscribers = new Map<string, Set<Callback>>();
  const privacyListeners = new Set<(e: { customerPrivacy: CustomerPrivacyData }) => void>();
  let started = false;
  let stopped = false;
  const fail = (error: unknown) => queueMicrotask(() => { throw error; });
  const ok = () => !stopped && permitted(o.analytics.consent, o.permissions);

  const api: CustomPixelApi = {
    analytics: { subscribe: (name, cb) => { const set = subscribers.get(name) ?? new Set<Callback>(); set.add(cb as Callback); subscribers.set(name, set); return Promise.resolve(undefined); } },
    browser: o.browser ?? pageBrowser(win),
    get init() {
      const c = o.analytics.consent;
      const base: PixelInit = {
        context: pixelContext(win), customerPrivacy: privacy(c),
        data: { cart: null, customer: null, purchasingCompany: null, shop: { countryCode: "", myshopifyDomain: "", name: "", paymentSettings: { currencyCode: "" }, storefrontUrl: win.location.origin } },
      };
      return { ...base, ...o.init };
    },
    settings: o.settings ?? {},
    customerPrivacy: { subscribe: (_name, cb) => { privacyListeners.add(cb); return Promise.resolve(undefined); } },
  };

  const start = () => {
    if (!ok() || started) return; // ok() first: it reads the answer again, and a change it finds is announced at once, which can start the pixel from inside this call
    started = true;
    try {
      if (typeof pixel === "function") void Promise.resolve(pixel(api)).catch(fail);
      else void new AsyncFunction("analytics", "init", "browser", "settings", "api", pixel)(api.analytics, api.init, api.browser, api.settings, api).catch(fail);
    } catch (error) { fail(error); }
  };
  const onConsent = () => {
    start();
    if (started && ok()) for (const l of [...privacyListeners]) { try { l({ customerPrivacy: privacy(o.analytics.consent) }); } catch (error) { fail(error); } }
  };
  const changes = ["visitorConsentCollected", "archway:consent"];
  for (const n of changes) win.document.addEventListener(n, onConsent);
  void o.analytics.subscribe("all_events", (event) => { // exempt from the core's consent rule because this host applies the pixel's own declared purposes (a pixel that declares none always runs)
    start();
    if (!started || !ok()) return;
    for (const key of eventKeys(event)) for (const cb of [...(subscribers.get(key) ?? [])]) { try { (cb as (e: ShopifyEvent) => void)(event); } catch (error) { fail(error); } }
  }, { consentExempt: true });
  start();

  return {
    get running() { return started && !stopped; },
    stop() { stopped = true; subscribers.clear(); privacyListeners.clear(); for (const n of changes) win.document.removeEventListener(n, onConsent); },
  };
}
export type { ShopifyStandardEvent, ShopifyCustomEvent, StandardEventName };
