// `@archwayai/pixel/hydrogen`: Archway for Hydrogen 2026-10 storefronts. `archwayDestination` maps the bus's events into the core spec; `installAnalyticsBus` stands in for
// the bus when a storefront renders no `ShopifyScripts`. Nothing here imports `@shopify/hydrogen`, and nothing here makes a request.
export { archwayDestination } from "./destination.ts";
export type { ArchwayDestination } from "./destination.ts";
export { installAnalyticsBus } from "./bus.ts";
export type { BusOptions, InstalledBus } from "./bus.ts";
export { HYDROGEN, BUS_EVENTS } from "./map.ts";
export * from "./types.ts";
