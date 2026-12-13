// IIFE entry: dist/archway-cmp.global.js exposes `window.ArchwayCMP` (`ArchwayCMP.init(config)`), and starts itself from
// data attributes on its own <script> tag when it has data-config, data-policy-revision or data-shop (unless data-auto-init="false").
import { init } from "./init.ts";
import type { InitConfig } from "./init.ts";

export { init } from "./init.ts";
export { getCmp } from "./instance.ts";
export { consentScope, combineScopes } from "./scope.ts";
export { regionFromHeaders, ruleForRegion, REGION_RULES } from "./region.ts";
export { googleConsentMode } from "./google.ts";
export { VERSION as version } from "./version.ts";

/** Read config from the script tag. data-config (JSON) is the base; single attributes override it. */
export function configFromScript(script: HTMLScriptElement): InitConfig {
  const d = script.dataset;
  let config: InitConfig = {};
  if (d.config) {
    try { const parsed = JSON.parse(d.config) as unknown; if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) config = parsed as InitConfig; } catch { /* ignore a malformed data-config */ }
  }
  const set = <K extends keyof InitConfig>(k: K, v: InitConfig[K] | undefined) => { if (v !== undefined && v !== "") config[k] = v; };
  set("shop", d.shop);
  set("tenant", d.tenant);
  set("customerId", d.customerId);
  set("policyRevision", d.policyRevision);
  set("region", d.region);
  set("recordConsent", d.recordEndpoint);
  if (d.shopifyForward !== undefined || d.shopifyMode !== undefined)
    config.shopify = { ...(config.shopify ?? {}), ...(d.shopifyForward !== undefined ? { forward: d.shopifyForward === "true" } : {}), ...(d.shopifyMode === "replace" || d.shopifyMode === "wrap" ? { mode: d.shopifyMode } : {}) };
  if (d.banner === "false") config.banner = false;
  else if (d.privacyPolicyUrl) {
    const banner = config.banner && typeof config.banner === "object" ? config.banner : {};
    config.banner = { ...banner, links: [...(banner.links ?? []), { label: d.privacyPolicyLabel || "Privacy policy", href: d.privacyPolicyUrl }] };
  }
  return config;
}

try {
  const script = typeof document !== "undefined" ? (document.currentScript as HTMLScriptElement | null) : null;
  if (script && script.dataset.autoInit !== "false" && (script.dataset.config || script.dataset.policyRevision || script.dataset.shop)) init(configFromScript(script));
} catch { /* the CMP must never break the page */ }
