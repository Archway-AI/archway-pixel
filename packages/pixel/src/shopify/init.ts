import { init } from "../index.ts";
import type { Pixel, PixelConfig } from "../pixel.ts";
import { createShopifyAnalytics } from "./analytics.ts";
import type { ShopifyAnalytics, ShopifyAnalyticsOptions } from "./analytics.ts";
import { engineEncoder } from "./engine.ts";

export type ShopifyConfig = Omit<PixelConfig, "encode"> & ShopifyAnalyticsOptions & {
  /** `engine` (default): the body today's engine collector accepts, with Shopify names. `archway`: the core batch as is (`archway.event.v1`). */
  encode?: "engine" | "archway";
};

/** Starts the core pixel (replacing a previous one) with the chosen encoder, and returns it with Shopify's `analytics` over it. */
export function initShopify(config: ShopifyConfig): { pixel: Pixel; analytics: ShopifyAnalytics } {
  const made: { pixel?: Pixel } = {}; // the encoder reads the pixel it will belong to
  const encode = config.encode === "archway" ? undefined : engineEncoder({ clientIdSource: () => made.pixel?.clientIdSource, window: config.window });
  const pixel = (made.pixel = init({ ...config, encode, batchSize: Math.min(config.batchSize ?? 20, 100) })); // the engine takes at most 100 events a request
  return { pixel, analytics: createShopifyAnalytics(pixel, { window: config.window, currency: config.currency, publishStandard: config.publishStandard, newId: config.newId }) };
}
