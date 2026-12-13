// `@archwayai/pixel/shopify`: the Shopify compatibility layer over the vendor-neutral core. Shopify's names and payload shapes in, the core spec out (and back),
// the encoder for today's engine collector, and a host for existing custom pixels. docs/mapping.md lists every row of the translation.
export * from "./types.ts";
export { REGISTRY, STANDARD_EVENT_NAMES, SHOPIFY_NAME_OF_CORE, isStandardEvent } from "./registry.ts";
export type { RegistryEntry, TranslateContext } from "./registry.ts";
export { createShopifyAnalytics } from "./analytics.ts";
export type { ShopifyAnalytics, ShopifyAnalyticsOptions } from "./analytics.ts";
export { engineEncoder, ENGINE_EVENTS, purchaseId } from "./engine.ts";
export type { EngineBody, EngineEvent, EngineEncoderOptions } from "./engine.ts";
export { initShopify } from "./init.ts";
export type { ShopifyConfig } from "./init.ts";
export { runCustomPixel, pageBrowser, permitted } from "./custom-pixel.ts";
export type { CustomPixelApi, CustomPixelHandle, CustomPixelOptions, Permissions } from "./custom-pixel.ts";
export { pixelContext } from "./context.ts";
