// @archwayai/pixel: the Archway Event Spec's browser SDK. Vendor-neutral core; Shopify compatibility is the layer in `@archwayai/pixel/shopify`.
import { createPixel } from "./pixel.ts";
import type { Pixel, PixelConfig } from "./pixel.ts";

export { createPixel } from "./pixel.ts";
export type { Pixel, PixelConfig, Encoder, Listener, EventOptions, SubscribeOptions } from "./pixel.ts";
export * from "./consent.ts";
export { PROTOCOL_VERSION, SERVER_ONLY_EVENTS, EVENT_NAMES, ISO_4217, sanitizeId } from "./spec/names.ts";
export type { ArchwayEvent, ArchwayBatch, ConsentBlock, EventContext, Identity, Product, EventProperties, FamilyEventName, EventType } from "./spec/types.ts";
export { toMinor, toDecimal, minorDigits } from "./money.ts";
export { parseClickIds, parseCampaign, CLICK_ID_PARAMS, makeFbc, makeFbp } from "./clickids.ts";
export type { ClickIds, Campaign } from "./clickids.ts";
export { CID_COOKIE } from "./identity.ts";
export type { Touch } from "./identity.ts";
export { browserTransport } from "./transport.ts";
export type { Transport, SendResult } from "./transport.ts";
export { VERSION } from "./version.ts";

let current: Pixel | undefined;

/** Starts the pixel for this page and replaces a previous one. */
export function init(config: PixelConfig): Pixel {
  current?.destroy();
  current = createPixel(config);
  return current;
}
export const getPixel = (): Pixel | undefined => current;
