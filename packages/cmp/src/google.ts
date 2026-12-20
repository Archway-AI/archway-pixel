// Google Consent Mode v2 (docs/compat.md section 6). The CMP writes consent; it never loads a Google script.
// `default` runs synchronously when the CMP starts, so it precedes any `config` or `event` from tags placed after this script.
import { googleConsent } from "./adapters.mjs";
import type { CmpPlugin } from "./cmp.ts";
import { applyGpc } from "./gpc.ts";
import type { Categories } from "./types.ts";

type ConsentState = "granted" | "denied";
export type GoogleConsentParams = {
  ad_storage: ConsentState; ad_user_data: ConsentState; ad_personalization: ConsentState; analytics_storage: ConsentState;
  functionality_storage: ConsentState; personalization_storage: ConsentState; security_storage: ConsentState;
};
export type GoogleOptions = { /** `wait_for_update` in ms on the default command. Default 500. */ waitForUpdate?: number };
type Gtag = (...args: unknown[]) => void;

/**
 * The seven consent types from the categories, extending `googleConsent()` (which maps the four v2 types):
 * analytics → analytics_storage; marketing → ad_storage; marketing and sale of data → ad_user_data and ad_personalization
 * (all three denied under GPC); preferences → functionality_storage and personalization_storage; security_storage is always granted (necessary).
 */
export function googleConsentMode(categories: Categories, gpc = false): GoogleConsentParams {
  const c = applyGpc(categories, gpc);
  const g = (v: boolean): ConsentState => (v ? "granted" : "denied");
  return {
    ...googleConsent({ analytics: c.analytics, adStorage: c.marketing, adUserData: c.marketing && c.saleOfData, adPersonalization: c.marketing && c.saleOfData }),
    functionality_storage: g(c.preferences),
    personalization_storage: g(c.preferences),
    security_storage: "granted",
  } as GoogleConsentParams;
}

/** `window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);}` exactly as Google documents it; an existing gtag is kept. */
export function ensureGtag(win: Window): Gtag {
  const w = win as Window & { dataLayer?: unknown[]; gtag?: Gtag };
  w.dataLayer = w.dataLayer || [];
  if (typeof w.gtag !== "function") {
    w.gtag = function gtag() {
      // eslint-disable-next-line prefer-rest-params -- Google's snippet pushes the Arguments object itself
      w.dataLayer!.push(arguments);
    };
  }
  return w.gtag;
}

/** Plugin: `consent default` (rule defaults minus GPC, `wait_for_update`) at start, then `consent update` for a stored choice and on every change. */
export function googleConsentPlugin(win: Window, opts: GoogleOptions = {}): CmpPlugin {
  return (state, change) => {
    if (change.action === "gpc") return;
    const gtag = ensureGtag(win);
    if (change.initial) {
      const wait = Number.isInteger(opts.waitForUpdate) && opts.waitForUpdate! > 0 ? opts.waitForUpdate! : 500;
      // No `region` key: the CMP already resolved this visitor's region, and a region-scoped default that disagrees with Google's own geolocation would leave no default at all.
      const defaults = googleConsentMode(state.rule.defaults, state.gpc), current = googleConsentMode(state.categories, state.gpc);
      gtag("consent", "default", { ...defaults, wait_for_update: wait });
      if (state.choice || JSON.stringify(current) !== JSON.stringify(defaults)) gtag("consent", "update", current); // a stored choice, or a refusal of an older revision, that differs from the defaults
      return;
    }
    gtag("consent", "update", googleConsentMode(state.categories, state.gpc));
  };
}
