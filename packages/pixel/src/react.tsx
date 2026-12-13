// `@archwayai/pixel/react`: the pixel for React 18 and 19.
//   <ArchwayPixelProvider config={config} bus>   starts the pixel once and stops it on unmount; `bus` also installs window.Shopify.analytics when there is none
//   useArchwayPixel(), useShopifyAnalytics()      the pixel and Shopify's `analytics` object over it
//   <ArchwayHydrogenBridge />                     adds `archwayDestination` to the Hydrogen bus while mounted
// The pixel starts while the provider renders, not in an effect: React runs a child's effect before its parent's, and a child such as Hydrogen's `useCartAnalytics()`
// needs the bus at that moment. A browser-only library: on the server nothing starts and the hooks return `undefined`. Pass a config that stays the same object
// between renders (a module constant, or `useMemo`); a new object each render restarts the pixel.
import { createContext, useContext, useEffect } from "react";
import type { ReactNode } from "react";
import { shopifyConsent } from "./consent.ts";
import { archwayDestination } from "./hydrogen/destination.ts";
import { installAnalyticsBus } from "./hydrogen/bus.ts";
import type { BusOptions, InstalledBus } from "./hydrogen/bus.ts";
import type { HydrogenBus } from "./hydrogen/types.ts";
import type { Pixel } from "./pixel.ts";
import type { ShopifyAnalytics } from "./shopify/analytics.ts";
import { initShopify } from "./shopify/init.ts";
import type { ShopifyConfig } from "./shopify/init.ts";

export type ArchwayContextValue = { pixel: Pixel; analytics: ShopifyAnalytics };
type Handle = ArchwayContextValue & {
  /** Keeps the pixel: cancels a stop that is waiting. */
  keep(): void;
  /** Stops the pixel after the current task, unless something keeps it first. Strict Mode unmounts and remounts inside one task, so it never stops one that is still wanted. */
  release(): void;
};
const Context = createContext<ArchwayContextValue | undefined>(undefined);
const started = new WeakMap<object, Handle>();
type BusChoice = boolean | Omit<BusOptions, "consent" | "pixel"> | undefined;

function acquire(config: ShopifyConfig, bus: BusChoice): Handle {
  const have = started.get(config);
  if (have) { have.keep(); return have; }
  const { pixel, analytics } = initShopify(config);
  const installed: InstalledBus | undefined = bus
    ? installAnalyticsBus({ ...(bus === true ? {} : bus), window: config.window, consent: config.consent ?? shopifyConsent(config.window), pixel })
    : undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const handle: Handle = {
    pixel, analytics,
    keep() { if (timer !== undefined) clearTimeout(timer); timer = undefined; },
    release() {
      handle.keep();
      timer = setTimeout(() => {
        if (started.get(config) !== handle) return;
        started.delete(config);
        installed?.destroy();
        analytics.destroy();
        pixel.destroy();
      }, 0);
    },
  };
  started.set(config, handle);
  return handle;
}

export type ArchwayPixelProviderProps = {
  config: ShopifyConfig;
  /** Install a Hydrogen-compatible `window.Shopify.analytics` when the page has none (a storefront that renders no `ShopifyScripts`). Options are `installAnalyticsBus`'s. */
  bus?: boolean | Omit<BusOptions, "consent" | "pixel">;
  children?: ReactNode;
};

/** Starts the pixel once for its subtree and stops it on unmount. */
export function ArchwayPixelProvider({ config, bus, children }: ArchwayPixelProviderProps) {
  const handle = typeof window === "undefined" ? undefined : acquire(config, bus);
  useEffect(() => {
    const mine = acquire(config, bus); // a Strict Mode remount keeps the pixel, and the bus, that the children already hold
    return () => mine.release();
    // `bus` is read at the first start only: it is an install-time choice.
  }, [config]);
  return <Context.Provider value={handle}>{children}</Context.Provider>;
}

/** The pixel of the nearest provider, or `undefined` on the server. */
export function useArchwayPixel(): Pixel | undefined {
  return useContext(Context)?.pixel;
}
/** Shopify's `analytics` object (subscribe, publish) over the provider's pixel, or `undefined` on the server. */
export function useShopifyAnalytics(): ShopifyAnalytics | undefined {
  return useContext(Context)?.analytics;
}

/** Adds `archwayDestination` to `window.Shopify.analytics` while the component is mounted. A no-op when there is no bus yet (render `ShopifyScripts` or pass `bus` to the provider). */
export function useArchwayHydrogenBridge(options: { name?: string; currency?: string } = {}): void {
  const pixel = useArchwayPixel();
  const { name, currency } = options;
  useEffect(() => {
    const bus = (window as unknown as { Shopify?: { analytics?: HydrogenBus } }).Shopify?.analytics;
    return pixel && bus ? bus.addDestination(archwayDestination(pixel, { name, currency })) : undefined;
  }, [pixel, name, currency]);
}
/** The component form of `useArchwayHydrogenBridge`. */
export function ArchwayHydrogenBridge(props: { name?: string; currency?: string }): null {
  useArchwayHydrogenBridge(props);
  return null;
}
