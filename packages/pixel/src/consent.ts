// Consent as the pixel sees it: four categories (Shopify's), and whether the visitor's answer is known yet.
// While the answer is unknown (an opt-in region before the banner is answered, or the CMP script not loaded yet) nothing leaves the browser.
// Once it is known, an analytics "no" discards what was queued and a "yes" sends it. Every read of the page is guarded: an error is "no signal", never a grant.
import { notifyManualConsentChange } from "./consent-observers.ts";
import type { ConsentBlock } from "./spec/types.ts";

export type ConsentCategories = { analytics: boolean; marketing: boolean; preferences: boolean; saleOfData: boolean };
/** `source`: who answered. `region`: ISO country or country-subdivision (US-CA) when the CMP knows it. `gpc`: Global Privacy Control was on. */
export type ConsentSnapshot = { decided: boolean; categories: ConsentCategories; region?: string; source: ConsentBlock["source"]; gpc?: boolean; policyRevision?: string };
export type ConsentSource = { read(): ConsentSnapshot; subscribe(onChange: () => void): () => void };

export const NO_CONSENT: ConsentCategories = { analytics: false, marketing: false, preferences: false, saleOfData: false };
export const ALL_CONSENT: ConsentCategories = { analytics: true, marketing: true, preferences: true, saleOfData: true };

/** The four-value Archway consent scope. No answer is `unknown`; a "no" to analytics is `denied`; GPC and a sale-of-data opt-out cap `marketing` at `analytics`. */
export function consentScope(s: ConsentSnapshot): ConsentBlock["consent_scope"] {
  if (!s.decided) return "unknown";
  if (!s.categories.analytics) return "denied";
  return s.categories.marketing && s.categories.saleOfData && !s.gpc ? "marketing" : "analytics";
}

/** The consent block of an event: the snapshot in measurement.v1's four purposes plus Shopify's two extra categories. */
export function consentBlock(s: ConsentSnapshot): ConsentBlock {
  const t = (on: boolean) => (!s.decided ? "unknown" : on ? "granted" : "denied"); // no answer yet means nothing is granted, whatever a source reports
  const share = s.categories.marketing && s.categories.saleOfData && !s.gpc;
  return {
    policy_revision: s.policyRevision ?? "unversioned",
    analytics_storage: t(s.categories.analytics), ad_storage: t(s.categories.marketing && !s.gpc), ad_user_data: t(share), ad_personalization: t(share),
    functionality_storage: t(s.categories.preferences), sale_of_data: t(s.categories.saleOfData && !s.gpc),
    consent_scope: consentScope(s), ...(s.region ? { region: s.region } : {}), source: s.source, ...(s.gpc ? { gpc: true } : {}),
  };
}

/** The slice of `window.Shopify.customerPrivacy` the pixel reads. Archway CMP implements it; so does Shopify's own script. */
export type CustomerPrivacyReader = {
  analyticsProcessingAllowed(): boolean;
  marketingAllowed(): boolean;
  preferencesProcessingAllowed(): boolean;
  saleOfDataAllowed(): boolean;
  shouldShowBanner?(): boolean;
  getRegion?(): string | undefined;
  /** Set by Archway CMP, so the pixel can tell it from Shopify's own script. */
  archwayCmp?: boolean;
  /** Archway CMP's region as "DE" or "US-CA". Shopify's `getRegion()` returns the same place as "DE" or "USCA". */
  archwayRegion?: string;
  policyRevision?: string;
};

/** "DE" stays; Shopify's "USCA" becomes "US-CA"; Archway CMP's own `archwayRegion` wins. */
const regionOf = (p: CustomerPrivacyReader): string | undefined => {
  const r = p.archwayRegion || p.getRegion?.() || undefined;
  return r && /^[A-Z]{4}$/.test(r) ? `${r.slice(0, 2)}-${r.slice(2)}` : r;
};

/** Global Privacy Control caps every source the same way: marketing and data sale off, whatever the source reported. The pixel applies it to each read, so a static or manual source is capped too. */
export function capGpc(s: ConsentSnapshot, win: Window): ConsentSnapshot {
  let on = s.gpc === true;
  try { on ||= (win.navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true; } catch { /* an unreadable signal is no signal */ }
  return on ? { ...s, categories: { ...s.categories, marketing: false, saleOfData: false }, gpc: true } : s;
}

const CHANGE_EVENTS = ["visitorConsentCollected", "archway:consent"];
const UNKNOWN: ConsentSnapshot = { decided: false, categories: NO_CONSENT, source: "unknown" };

/** Reads consent from `window.Shopify.customerPrivacy` (Archway CMP, or Shopify's script). Waits, bounded, for the API to appear. */
export function shopifyConsent(win: Window = window): ConsentSource {
  const api = () => (win as { Shopify?: { customerPrivacy?: CustomerPrivacyReader } }).Shopify?.customerPrivacy;
  const gpc = () => { try { return (win.navigator as { globalPrivacyControl?: boolean }).globalPrivacyControl === true || undefined; } catch { return undefined; } };
  return {
    read() {
      try {
        const p = api();
        if (!p) return { ...UNKNOWN, gpc: gpc() };
        const categories = { analytics: !!p.analyticsProcessingAllowed(), marketing: !!p.marketingAllowed(), preferences: !!p.preferencesProcessingAllowed(), saleOfData: !!p.saleOfDataAllowed() };
        // Allowed means nothing is left to ask for the pixel; a banner still waiting on an opt-in answer means the answer is unknown.
        return { decided: categories.analytics || !(p.shouldShowBanner?.() ?? false), categories, region: regionOf(p), source: p.archwayCmp ? "cmp" : "shopify", gpc: gpc(), policyRevision: p.policyRevision };
      } catch { return { ...UNKNOWN, gpc: gpc() }; }
    },
    subscribe(onChange) {
      for (const name of CHANGE_EVENTS) win.document.addEventListener(name, onChange);
      let waited = 0;
      const poll = api() ? undefined : setInterval(() => { // the script may load after the pixel: look for it for 20 s
        waited += 250;
        if (api()) { clearInterval(poll); onChange(); } else if (waited >= 20_000) clearInterval(poll);
      }, 250);
      return () => { for (const name of CHANGE_EVENTS) win.document.removeEventListener(name, onChange); clearInterval(poll); };
    },
  };
}

/** A fixed answer, for sites that run no CMP (or for a test). */
export function staticConsent(categories: Partial<ConsentCategories> | boolean): ConsentSource {
  const value: ConsentSnapshot = { decided: true, source: "static", categories: typeof categories === "boolean" ? (categories ? ALL_CONSENT : NO_CONSENT) : { ...NO_CONSENT, ...categories } };
  return { read: () => value, subscribe: () => () => {} };
}

/** A consent source the page drives itself. */
export function manualConsent(initial: ConsentSnapshot = UNKNOWN): ConsentSource & { set(next: ConsentSnapshot): void } {
  let current = initial;
  const listeners = new Set<() => void>();
  return {
    read: () => current,
    set(next) {
      current = next;
      for (const l of [...listeners]) l();
      notifyManualConsentChange();
    },
    subscribe(l) { listeners.add(l); return () => { listeners.delete(l); }; },
  };
}
