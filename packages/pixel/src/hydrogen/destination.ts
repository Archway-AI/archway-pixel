// `archwayDestination`: an analytics destination for Hydrogen 2026-10's bus. A store adds one line:
//   addAnalyticsDestination(archwayDestination(config))
// It subscribes to every bus event and maps each into the core spec (map.ts). Pass a pixel you already have, or a config and it starts one when the bus calls `setup`.
import type { Pixel } from "../pixel.ts";
import { initShopify } from "../shopify/init.ts";
import type { ShopifyConfig } from "../shopify/init.ts";
import type { ShopifyAnalytics } from "../shopify/analytics.ts";
import { BUS_EVENTS, HYDROGEN } from "./map.ts";
import type { BusDestination, BusEventName, BusPayloads } from "./types.ts";

export type ArchwayDestination = BusDestination & { readonly pixel: Pixel | undefined; readonly analytics: ShopifyAnalytics | undefined };
const isPixel = (x: Pixel | ShopifyConfig): x is Pixel => typeof (x as Pixel).track === "function";

export function archwayDestination(source: Pixel | ShopifyConfig, options: { name?: string; currency?: string } = {}): ArchwayDestination {
  let started: { pixel: Pixel; analytics?: ShopifyAnalytics } | undefined;
  let teardown: (() => void) | undefined;
  return {
    name: options.name ?? "archway",
    get pixel() { return started?.pixel; },
    get analytics() { return started?.analytics; },
    setup({ subscribe }) {
      teardown?.(); // set up twice without a cleanup between: the first one goes
      const own = isPixel(source) ? undefined : initShopify(source);
      const pixel = isPixel(source) ? source : own!.pixel;
      started = { pixel, analytics: own?.analytics };
      const off = BUS_EVENTS.map((event: BusEventName) => subscribe(event, (payload) => (HYDROGEN[event] as (v: Pixel, p: BusPayloads[BusEventName], c: { currency?: string }) => void)(pixel, payload, { currency: options.currency })));
      return (teardown = () => {
        for (const o of off) o();
        own?.analytics.destroy();
        if (own) pixel.destroy();
        started = undefined;
        teardown = undefined;
      });
    },
  };
}
