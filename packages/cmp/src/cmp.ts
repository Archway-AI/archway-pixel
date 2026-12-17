// The CMP core: resolves the region rule, loads the stored choice, applies GPC, and publishes every change to the shared signals.
// Every call into the page is guarded; an error is reported through `onError` and never stops the page or a pixel event.
import { readConsentCookieAndGpc, packCategories, packUnset, unpackCategories, unpackUnset, writeConsentCookie, CONSENT_COOKIE } from "./cookie.ts";
import type { StoredConsent } from "./cookie.ts";
import { gpcObjection, readGpc } from "./gpc.ts";
import { googleConsentPlugin } from "./google.ts";
import type { GoogleOptions } from "./google.ts";
import { recordConsentPlugin } from "./record.ts";
import type { RecordOptions } from "./record.ts";
import { resolveRegion, ruleForRegion } from "./region.ts";
import type { RegionOverrides } from "./region.ts";
import { headlessFields, installCustomerPrivacy, toShopifyConsent, visitorConsentDetail } from "./shopify.ts";
import type { HeadlessFields, NativeCustomerPrivacy, SetTrackingConsentInput } from "./shopify.ts";
import { deriveState } from "./state.ts";
import type { ConsentState } from "./state.ts";
import { ALL, CATEGORIES, NONE } from "./types.ts";
import type { Categories, Category, ConsentAction, ConsentSource } from "./types.ts";

export type CmpConfig = {
  /** The banner/policy revision. Changing it invalidates every stored choice. Default "1". */
  policyRevision?: string;
  /** Shop (myshopify domain) and tenant, for the consent record. */
  shop?: string;
  tenant?: string;
  /** Signed-in customer id, if any. */
  customerId?: string | null;
  /** Header-provided region: `{ country, province }`, `"US-CA"` or `"DE"`. Falls back to `window.__ARCHWAY_REGION__`, then `<meta name="archway-region">`. */
  region?: unknown;
  regionOverrides?: RegionOverrides;
  shopify?: {
    /** Install `window.Shopify.customerPrivacy`. Default true. */
    install?: boolean;
    /** `wrap` (default) keeps a Shopify-defined object reachable behind ours; `replace` does not. */
    mode?: "wrap" | "replace";
    /** Also call Shopify's own `setTrackingConsent` when the visitor saves a choice, if Shopify's script is on the page. Default false. */
    forward?: boolean;
    /** Headless keys sent with a forwarded `setTrackingConsent` (compat.md section 4). */
    headless?: HeadlessFields;
  };
  /** Google Consent Mode v2: `default` at start, `update` on every change. `false` turns it off. */
  google?: false | GoogleOptions;
  cookie?: { name?: string; domain?: string; maxAgeDays?: number };
  /**
   * Public IAB signals, default off. With a flag off nothing is installed.
   * With a flag on, the matching installer runs; without one nothing is installed and `onError` says why.
   * `__tcfapi` needs an IAB-enrolled installer (`tcfInstaller` from `@archwayai/cmp/tcf`); GPP requires a host-provided installer.
   */
  publish?: { tcf?: boolean; gpp?: boolean };
  tcf?: { install?: SignalInstaller };
  gpp?: { install?: SignalInstaller };
  /** POST each consent record (docs/consent-record.md) to this endpoint. Default: none. */
  recordConsent?: string | RecordOptions;
  onChange?: (state: ConsentState) => void;
  onError?: (error: unknown, where: string) => void;
  /** For tests. */
  now?: () => number;
};

export type SaveOptions = { source?: ConsentSource; headless?: HeadlessFields; metafields?: SetTrackingConsentInput["metafields"] };

export type Cmp = {
  readonly config: CmpConfig;
  getState(): ConsentState;
  subscribe(listener: (state: ConsentState) => void): () => void;
  acceptAll(opts?: SaveOptions): void;
  rejectAll(opts?: SaveOptions): void;
  /** Save a custom choice. A category left out keeps its current value (the choice, or the region's default before one) and stays unset: Shopify reports it as `''`. */
  save(categories: Partial<Categories>, opts?: SaveOptions & { action?: ConsentAction }): void;
  /** Withdraw consent: everything optional off, recorded as `withdraw`. */
  withdraw(opts?: SaveOptions): void;
  shouldShowBanner(): boolean;
  destroy(): void;
};

const sameCategories = (a: Categories, b: Categories) => a.analytics === b.analytics && a.marketing === b.marketing && a.preferences === b.preferences && a.saleOfData === b.saleOfData;
export const actionFor = (c: Categories): ConsentAction => (sameCategories(c, ALL) ? "accept_all" : sameCategories(c, NONE) ? "reject_all" : "custom");

/** Installs a public signal API (`__tcfapi`, `__gpp`) for the CMP. May return a promise; a rejection is reported, never thrown. */
export type SignalInstaller = (cmp: Pick<Cmp, "getState" | "subscribe">) => unknown;

/** A change-notification hook used by later layers (Google Consent Mode, the consent record, publishers). */
export type CmpPlugin = (state: ConsentState, change: { action: ConsentAction | null; initial: boolean; source: ConsentSource }) => void;

export function createCmp(config: CmpConfig = {}, win: Window = window, extraPlugins: CmpPlugin[] = []): Cmp {
  const record = typeof config.recordConsent === "string" ? { endpoint: config.recordConsent } : config.recordConsent;
  const clock = () => (config.now ? config.now() : Date.now());
  const plugins: CmpPlugin[] = [
    ...(config.google === false ? [] : [googleConsentPlugin(win, config.google ?? {})]),
    ...(record?.endpoint ? [recordConsentPlugin(win, record, { shop: config.shop, tenant: config.tenant, customerId: config.customerId }, clock)] : []),
    ...extraPlugins,
  ];
  const onError = (error: unknown, where: string) => { try { config.onError?.(error, where); } catch { /* the reporter itself failed */ } };
  const guard = <T>(where: string, fn: () => T, fallback: T): T => { try { return fn(); } catch (e) { onError(e, where); return fallback; } };
  const now = () => guard("clock", () => (config.now ? config.now() : Date.now()), Date.now());
  const doc = guard("document", () => win.document, undefined);
  const policyRevision = typeof config.policyRevision === "string" && config.policyRevision ? config.policyRevision : "1";
  const cookieOpts = { name: config.cookie?.name ?? CONSENT_COOKIE, domain: config.cookie?.domain, maxAgeDays: config.cookie?.maxAgeDays };

  const region = guard("region", () => resolveRegion(config.region, win), null);
  const rule = guard("region rule", () => ruleForRegion(region, config.regionOverrides), ruleForRegion(null));
  const { stored, gpc: storedGpc } = guard("cookie read", () => readConsentCookieAndGpc(doc, { policyRevision, now: now(), name: cookieOpts.name, maxAgeDays: cookieOpts.maxAgeDays }), { stored: null, gpc: undefined });
  const objection = gpcObjection(guard("gpc", () => readGpc(win.navigator), false), storedGpc, now());
  const gpcAt = objection.observedAt;
  const newGpc = objection.active && gpcObjection(false, storedGpc, now()).active === false;

  // A choice made under a different regional rule carries over into an opt-in rule only if it was a full refusal.
  // Into an opt-out rule it always carries: dropping it would restore all-granted defaults over the visitor's objections.
  const derive = (from: StoredConsent | null, gpc: boolean) => {
    let choice: Categories | null = from?.c ? unpackCategories(from.c) : null;
    if (choice && from && from.rl !== rule.id && rule.model === "opt-in" && !sameCategories(choice, NONE)) choice = null;
    return deriveState({ rule, region, choice, unset: choice ? unpackUnset(from?.u) : [], gpc, policyRevision, source: choice ? "cookie" : "default", action: choice ? "load" : null, updatedAt: choice ? from!.t : null });
  };
  let state = derive(stored, objection.active);
  let seen = JSON.stringify(stored); // the cookie as this instance last read or wrote it
  const listeners = new Set<(s: ConsentState) => void>();
  let shopifyInstall: ReturnType<typeof installCustomerPrivacy> | undefined;
  let forwarding = false;

  const persist = () => guard("cookie write", () => {
    const value: StoredConsent = { v: 1, rev: policyRevision, c: state.choice ? packCategories(state.choice) : null, rg: state.regionCode, rl: rule.id, t: state.updatedAt ?? now(), act: state.action ?? "load" };
    const u = packUnset(state.unset);
    if (u) value.u = u;
    if (gpcAt !== undefined) value.gpc = gpcAt;
    writeConsentCookie(doc, value, cookieOpts);
    seen = JSON.stringify(readStored());
  }, undefined);
  const readStored = () => readConsentCookieAndGpc(doc, { policyRevision, now: now(), name: cookieOpts.name, maxAgeDays: cookieOpts.maxAgeDays }).stored;
  /** Another instance (another tab of the shop, or a page restored from the back/forward cache) may have saved a different answer to the shared cookie: read it before answering. */
  const refresh = () => guard("cookie refresh", () => {
    const now = readStored();
    if (JSON.stringify(now) === seen) return;
    seen = JSON.stringify(now);
    state = derive(now, state.gpc);
  }, undefined);

  const dispatch = (name: string, detail: unknown) => guard(`event ${name}`, () => { doc?.dispatchEvent(new CustomEvent(name, { detail })); }, undefined);

  const SHOPIFY_KEY: Record<Category, string> = { analytics: "analytics", marketing: "marketing", preferences: "preferences", saleOfData: "sale_of_data" };
  /** `set`: the categories the caller specified. Only those go to Shopify, so a partial call stays partial there too. */
  const forwardToShopify = (opts: SaveOptions, set: readonly Category[]) => {
    const native = shopifyInstall?.native() as NativeCustomerPrivacy | undefined;
    if (!config.shopify?.forward || !native || typeof native.setTrackingConsent !== "function" || forwarding || !state.choice) return;
    const sent = state.categories;
    const all = toShopifyConsent(sent) as Record<string, boolean>;
    const body: SetTrackingConsentInput = { ...Object.fromEntries(set.map((c) => [SHOPIFY_KEY[c], all[SHOPIFY_KEY[c]]])), ...(config.shopify.headless ?? {}), ...(opts.headless ?? {}) };
    if (opts.metafields) body.metafields = opts.metafields;
    forwarding = true;
    try {
      const result = native.setTrackingConsent.call(native, body, (data?: { error: string }) => {
        if (data && data.error) return onError(new Error(`Shopify setTrackingConsent: ${data.error}`), "shopify forward");
        // Some Shopify integrations always invoke the callback with success, so verify Shopify's live state afterward.
        guard("shopify forward check", () => {
          if (typeof native.analyticsProcessingAllowed === "function" && ((set.includes("analytics") && native.analyticsProcessingAllowed() !== sent.analytics) || (set.includes("marketing") && native.marketingAllowed?.() !== sent.marketing)))
            onError(new Error("Shopify setTrackingConsent reported success but its state differs"), "shopify forward");
        }, undefined);
      });
      if (result && typeof (result as Promise<unknown>).then === "function") (result as Promise<unknown>).then(undefined, (e) => onError(e, "shopify forward"));
    } catch (e) {
      onError(e, "shopify forward");
    } finally {
      forwarding = false;
    }
  };

  const publish = (action: ConsentAction | null, initial: boolean, source: ConsentSource) => {
    for (const plugin of plugins) guard("plugin", () => plugin(state, { action, initial, source }), undefined);
    if (state.choice && !initial) dispatch("visitorConsentCollected", visitorConsentDetail(state.categories)); // Shopify publishes it when consent is collected, not on every page load; `archway:consent` below still fires at load
    dispatch("archway:consent", { ...state, initial });
    guard("onChange", () => config.onChange?.(state), undefined);
    for (const l of [...listeners]) guard("listener", () => l(state), undefined);
  };

  const apply = (next: Categories, action: ConsentAction, opts: SaveOptions = {}, unset: readonly Category[] = []) => {
    const source = opts.source ?? "banner";
    state = deriveState({ rule, region, choice: { ...next }, unset, gpc: state.gpc, policyRevision, source, action, updatedAt: now() });
    persist();
    forwardToShopify(opts, CATEGORIES.filter((c) => !unset.includes(c)));
    publish(action, false, source);
  };

  const cmp: Cmp = {
    config,
    getState: () => { refresh(); return state; },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    acceptAll: (opts) => guard("acceptAll", () => apply(ALL, "accept_all", opts), undefined),
    rejectAll: (opts) => guard("rejectAll", () => apply(NONE, "reject_all", opts), undefined),
    save: (categories, opts = {}) => guard("save", () => {
      refresh(); // a partial save builds on the answer as it is now, not as this instance last saw it
      const base = state.choice ?? state.rule.defaults; // before a choice, what applies is the region's default (all on where opt-out), not "off"
      const next: Categories = { analytics: categories.analytics ?? base.analytics, marketing: categories.marketing ?? base.marketing, preferences: categories.preferences ?? base.preferences, saleOfData: categories.saleOfData ?? base.saleOfData };
      const before = state.choice ? state.unset : CATEGORIES; // with no choice yet, nothing has been specified
      const unset = before.filter((c) => categories[c] === undefined);
      apply(next, opts.action ?? actionFor(next), opts, unset);
    }, undefined),
    withdraw: (opts) => guard("withdraw", () => apply(NONE, "withdraw", opts), undefined),
    shouldShowBanner: () => state.rule.model === "opt-in" && !state.decided,
    destroy() { listeners.clear(); shopifyInstall?.uninstall(); },
  };

  if (config.shopify?.install !== false) {
    shopifyInstall = guard("shopify install", () => installCustomerPrivacy(win, {
      state: () => cmp.getState(),
      setTrackingConsent(input: SetTrackingConsentInput) {
        const pick = (v: unknown) => (typeof v === "boolean" ? v : undefined);
        cmp.save({ analytics: pick(input.analytics), marketing: pick(input.marketing), preferences: pick(input.preferences), saleOfData: pick(input.sale_of_data) }, { source: "api", headless: headlessFields(input), metafields: input.metafields });
      },
      onError,
    }, { mode: config.shopify?.mode }), undefined);
  }
  for (const signal of ["tcf", "gpp"] as const) {
    if (config.publish?.[signal] !== true) continue;
    const install = config[signal]?.install;
    if (typeof install !== "function") { onError(new Error(`publish.${signal} is on but no ${signal} installer was supplied; nothing was installed`), "publish"); continue; }
    const result = guard(`publish ${signal}`, () => install({ getState: cmp.getState, subscribe: cmp.subscribe }), undefined);
    if (result && typeof (result as Promise<unknown>).then === "function") (result as Promise<unknown>).then(undefined, (e) => onError(e, `publish ${signal}`));
  }
  if (gpcAt !== undefined && storedGpc !== gpcAt) persist(); // store (or refresh) the GPC objection for 180 days
  publish(state.action, true, state.source);
  if (newGpc) for (const plugin of plugins) guard("plugin", () => plugin(state, { action: "gpc", initial: true, source: state.source }), undefined);
  return cmp;
}
