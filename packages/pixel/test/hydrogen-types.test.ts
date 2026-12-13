// Typecheck-only proof (run by `pnpm typecheck`): what the pixel builds is assignable to Hydrogen 2026-10's own types, which come from the real
// `@shopify/hydrogen` devDependency. If Hydrogen changes the bus or a payload, this file stops compiling. The `it` only keeps the file a test file.
import type { AnalyticsEventName, PayloadFor, StorefrontAnalytics, StorefrontAnalyticsDestination } from "@shopify/hydrogen";
import { expect, it } from "vitest";
import { staticConsent } from "../src/index.ts";
import { archwayDestination, installAnalyticsBus } from "../src/hydrogen/index.ts";
import type { BusEventName, BusPayloads, HydrogenBus } from "../src/hydrogen/index.ts";
import { createPixel } from "../src/pixel.ts";
import { cartOf, line, product } from "./support/hydrogen-payloads.ts";

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
const sameNames: Equal<BusEventName, AnalyticsEventName> = true;
// Every payload Hydrogen publishes is one the mapping can read: its payload types are assignable to ours, event by event. A `false` here fails the compile.
type Readable = { [E in AnalyticsEventName]: [PayloadFor<E>] extends [BusPayloads[E]] ? true : false };
const readable: Readable[AnalyticsEventName] extends true ? true : false = true;

// The fixtures the behaviour tests publish are accepted by Hydrogen's own payload types, so they are shaped as the real bus carries them.
const realShaped = [
  { products: [product] } satisfies PayloadFor<"product_viewed">,
  { cart: cartOf([line("l1", 1)]), prevCart: null, currentLine: line("l1", 1) } satisfies PayloadFor<"product_added_to_cart">,
  { cart: cartOf([line("l1", 1)]), prevCart: cartOf([]), prevLine: line("l1", 2), currentLine: line("l1", 1) } satisfies PayloadFor<"product_removed_from_cart">,
  { cart: cartOf([line("l1", 1)]), prevCart: null } satisfies PayloadFor<"cart_updated">,
  { cart: cartOf([]) } satisfies PayloadFor<"cart_viewed">,
  { searchTerm: "hat" } satisfies PayloadFor<"search_viewed">,
  { collection: { id: "gid://shopify/Collection/7", handle: "hats" } } satisfies PayloadFor<"collection_viewed">,
];

it("is assignable to the real Hydrogen types", () => {
  const pixel = createPixel({ collector: "/c", consent: staticConsent(true) });
  const destination: StorefrontAnalyticsDestination = archwayDestination(pixel);
  const { bus, destroy } = installAnalyticsBus({ consent: staticConsent(true) });
  const real: StorefrontAnalytics = bus;
  const back: HydrogenBus = {} as StorefrontAnalytics; // and Hydrogen's own bus can stand where ours is expected
  expect([sameNames, readable, realShaped.length > 0, destination.name, typeof real.publish, typeof back]).toEqual([true, true, true, "archway", "function", "object"]);
  destroy();
  pixel.destroy();
});
