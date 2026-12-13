// window.Shopify.customerPrivacy, installed by Archway's script. Every name here is in docs/compat.md section 4.
// If Shopify's own script already defined the object, ours wraps it (its other methods stay reachable through the prototype);
// `mode: "replace"` drops that delegation. A Shopify script that assigns the object later is wrapped the same way.
import { shopifyConsent } from "./adapters.mjs";
import type { Categories } from "./types.ts";
import type { ConsentState } from "./state.ts";

type YesNo = "yes" | "no" | "";
export type VisitorConsentValues = { marketing: YesNo; analytics: YesNo; preferences: YesNo; sale_of_data: YesNo };
/** `setTrackingConsent` input (compat.md section 4): booleans, snake_case `sale_of_data`, optional `metafields` and the headless keys. */
export type SetTrackingConsentInput = {
  analytics?: boolean; marketing?: boolean; preferences?: boolean; sale_of_data?: boolean;
  metafields?: Array<{ key: string; value: string | null }>;
  headlessStorefront?: true; checkoutRootDomain?: string; storefrontRootDomain?: string; storefrontAccessToken?: string;
};
export type HeadlessFields = Pick<SetTrackingConsentInput, "headlessStorefront" | "checkoutRootDomain" | "storefrontRootDomain" | "storefrontAccessToken">;
export type TrackingConsentCallback = (data?: { error: string }) => void;
export type VisitorConsentCollectedDetail = {
  analyticsAllowed: boolean; marketingAllowed: boolean; preferencesAllowed: boolean; saleOfDataAllowed: boolean;
  firstPartyMarketingAllowed: boolean; thirdPartyMarketingAllowed: boolean;
};
/** The surface Archway installs. `archwayCmp`, `archwayRegion` and `policyRevision` are Archway additions the pixel reads. */
export type ArchwayCustomerPrivacy = {
  analyticsProcessingAllowed(): boolean;
  marketingAllowed(): boolean;
  preferencesProcessingAllowed(): boolean;
  saleOfDataAllowed(): boolean;
  currentVisitorConsent(): VisitorConsentValues;
  shouldShowBanner(): boolean;
  saleOfDataRegion(): boolean;
  /** Shopify's format: country plus region code with no separator (`"USCA"`, `"DE"`), `""` if unknown. */
  getRegion(): string;
  setTrackingConsent(consent: SetTrackingConsentInput, callback?: TrackingConsentCallback): Promise<void>;
  archwayCmp: true;
  /** The same region with a hyphen (`"US-CA"`). */
  archwayRegion: string;
  policyRevision: string;
};
type ShopifyGlobal = { customerPrivacy?: unknown; loadFeatures?: unknown };
export type NativeCustomerPrivacy = Partial<ArchwayCustomerPrivacy> & { setTrackingConsent?: (c: SetTrackingConsentInput, cb?: TrackingConsentCallback) => unknown };

const HEADLESS_KEYS = ["headlessStorefront", "checkoutRootDomain", "storefrontRootDomain", "storefrontAccessToken"] as const;

export function headlessFields(input: object | undefined): HeadlessFields {
  const out: Record<string, unknown> = {};
  for (const k of HEADLESS_KEYS) if (input && Object.hasOwn(input, k) && (input as Record<string, unknown>)[k] !== undefined) out[k] = (input as Record<string, unknown>)[k];
  return out as HeadlessFields;
}

/** Shopify's `setTrackingConsent` body for a choice, via `shopifyConsent()`. */
export const toShopifyConsent = (c: Categories) => shopifyConsent(c);

export function visitorConsentDetail(c: Categories): VisitorConsentCollectedDetail {
  return { analyticsAllowed: c.analytics, marketingAllowed: c.marketing, preferencesAllowed: c.preferences, saleOfDataAllowed: c.saleOfData, firstPartyMarketingAllowed: c.marketing, thirdPartyMarketingAllowed: c.marketing };
}

export type CustomerPrivacyCore = {
  state(): ConsentState;
  setTrackingConsent(input: SetTrackingConsentInput): void;
  onError(error: unknown, where: string): void;
};

/** Install (or wrap) `window.Shopify.customerPrivacy`. Returns the current Shopify object (if any) and an uninstaller. */
export function installCustomerPrivacy(win: Window, core: CustomerPrivacyCore, opts: { mode?: "wrap" | "replace" } = {}) {
  const w = win as Window & { Shopify?: ShopifyGlobal };
  if (w.Shopify == null) w.Shopify = {};
  const shopify = w.Shopify;
  if (typeof shopify !== "object") throw new TypeError("window.Shopify is not an object");
  const existing = shopify.customerPrivacy as (NativeCustomerPrivacy & { archwayCmp?: boolean }) | undefined;
  let native: NativeCustomerPrivacy | undefined = existing && typeof existing === "object" && !existing.archwayCmp ? existing : undefined;

  const build = (base: NativeCustomerPrivacy | undefined): ArchwayCustomerPrivacy => {
    const s = () => core.state();
    const yesNo = (v: boolean | undefined): YesNo => (v === undefined ? "" : v ? "yes" : "no");
    const api: ArchwayCustomerPrivacy = Object.create(opts.mode !== "replace" && base ? base : Object.prototype);
    Object.assign(api, {
      analyticsProcessingAllowed: () => s().categories.analytics,
      marketingAllowed: () => s().categories.marketing,
      preferencesProcessingAllowed: () => s().categories.preferences,
      saleOfDataAllowed: () => s().categories.saleOfData,
      currentVisitorConsent(): VisitorConsentValues {
        const { choice, gpc, unset } = s();
        const value = (c: keyof Categories) => (unset.includes(c) ? undefined : choice?.[c]); // a category the visitor never set is '' (shopify.dev)
        return { analytics: yesNo(value("analytics")), marketing: gpc ? "no" : yesNo(value("marketing")), preferences: yesNo(value("preferences")), sale_of_data: gpc ? "no" : yesNo(value("saleOfData")) };
      },
      shouldShowBanner: () => s().rule.model === "opt-in" && !s().decided,
      saleOfDataRegion: () => s().rule.model === "opt-out",
      getRegion: () => (s().region ? s().region!.country + (s().region!.province ?? "") : ""),
      setTrackingConsent(consent: SetTrackingConsentInput, callback?: TrackingConsentCallback): Promise<void> {
        let error: string | undefined;
        try {
          if (!consent || typeof consent !== "object") throw new TypeError("setTrackingConsent expects an object");
          core.setTrackingConsent(consent);
        } catch (e) {
          error = e instanceof Error ? e.message : String(e);
          core.onError(e, "setTrackingConsent");
        }
        try { callback?.(error ? { error } : undefined); } catch (e) { core.onError(e, "setTrackingConsent callback"); }
        return error ? Promise.reject(new Error(error)) : Promise.resolve();
      },
      // Shopify's two other boolean readers answer from Archway's choice too, so a wrapped Shopify object never reports consent the visitor did not give.
      firstPartyMarketingAllowed: () => s().categories.marketing,
      thirdPartyMarketingAllowed: () => s().categories.marketing && s().categories.saleOfData,
      archwayCmp: true,
    });
    Object.defineProperties(api, {
      archwayRegion: { enumerable: true, get: () => s().regionCode },
      policyRevision: { enumerable: true, get: () => s().policyRevision },
    });
    return api;
  };

  let current = build(native);
  Object.defineProperty(shopify, "customerPrivacy", {
    configurable: true,
    enumerable: true,
    get: () => current,
    set(value: unknown) {
      try {
        if (!value || typeof value !== "object" || value === current) return;
        if ((value as { archwayCmp?: boolean }).archwayCmp) { current = value as ArchwayCustomerPrivacy; return; }
        native = value as NativeCustomerPrivacy; // Shopify's script arrived after ours: keep ours in front of it.
        current = build(native);
      } catch (e) { core.onError(e, "customerPrivacy setter"); }
    },
  });

  // compat.md section 4: themes may call Shopify.loadFeatures([{ name: 'consent-tracking-api', version: '1.0' }], cb) before using the API.
  let shim: ((features: unknown, cb?: (error: Error | null) => void) => void) | undefined;
  if (typeof shopify.loadFeatures !== "function") {
    shim = (features, cb) => {
      const list = Array.isArray(features) ? features : [];
      const unsupported = list.filter((f) => !f || (f as { name?: unknown }).name !== "consent-tracking-api");
      queueMicrotask(() => {
        try { cb?.(unsupported.length ? new Error("Archway CMP provides only consent-tracking-api") : null); } catch (e) { core.onError(e, "loadFeatures callback"); }
      });
    };
    shopify.loadFeatures = shim;
  }

  return {
    api: () => current,
    native: () => native,
    uninstall() {
      try {
        Object.defineProperty(shopify, "customerPrivacy", { configurable: true, enumerable: true, writable: true, value: native });
        if (native === undefined) delete shopify.customerPrivacy;
        if (shim && shopify.loadFeatures === shim) delete shopify.loadFeatures;
      } catch (e) { core.onError(e, "uninstall"); }
    },
  };
}
