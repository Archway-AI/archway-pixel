import { CONSENT_COOKIE } from "../src/cookie.ts";

type W = Window & { Shopify?: Record<string, unknown>; dataLayer?: unknown[]; gtag?: unknown; __ARCHWAY_REGION__?: unknown; __tcfapi?: unknown; __gpp?: unknown };
export const w = window as W;

export function reset() {
  delete w.Shopify;
  delete w.dataLayer;
  delete w.gtag;
  delete w.__ARCHWAY_REGION__;
  delete w.__tcfapi;
  delete w.__gpp;
  document.cookie = `${CONSENT_COOKIE}=; Path=/; Max-Age=0`;
  document.cookie = "_archway_cid=; Path=/; Max-Age=0";
  document.head.innerHTML = "";
  document.body.innerHTML = "";
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: undefined });
}

export function setGpc(on: boolean) {
  Object.defineProperty(navigator, "globalPrivacyControl", { configurable: true, value: on });
}

export function events(name: string) {
  const seen: unknown[] = [];
  const fn = (e: Event) => seen.push((e as CustomEvent).detail);
  document.addEventListener(name, fn);
  return Object.assign(seen, { stop: () => document.removeEventListener(name, fn) });
}
