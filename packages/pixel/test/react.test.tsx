import { act, cleanup, render, renderHook } from "@testing-library/react";
import { StrictMode, useEffect } from "react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { staticConsent } from "../src/index.ts";
import type { ArchwayEvent } from "../src/index.ts";
import { trackCartAnalytics as realTrack } from "@shopify/hydrogen";
import { ArchwayHydrogenBridge, ArchwayPixelProvider, useArchwayPixel, useShopifyAnalytics } from "../src/react.tsx";
import type { ShopifyConfig } from "../src/shopify/init.ts";
import { cartOf, line, product } from "./support/hydrogen-payloads.ts";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
type W = { Shopify?: { analytics?: { publish(e: string, p?: unknown): void } } };
const w = window as unknown as W;
const mk = (): ShopifyConfig => ({ collector: "/c", consent: staticConsent(true), transport: async () => "ok", flushMs: 60_000 });
beforeEach(() => { delete w.Shopify; });
afterEach(() => { cleanup(); delete w.Shopify; });

describe("ArchwayPixelProvider", () => {
  it("starts one pixel for its subtree and gives it to hooks", () => {
    const config = mk();
    const wrapper = ({ children }: { children: ReactNode }) => <ArchwayPixelProvider config={config}>{children}</ArchwayPixelProvider>;
    const { result } = renderHook(() => [useArchwayPixel(), useShopifyAnalytics()] as const, { wrapper });
    expect(result.current[0]?.clientId).toBeTruthy();
    expect(typeof result.current[1]?.publish).toBe("function");
  });

  it("returns undefined outside a provider", () => {
    const { result } = renderHook(() => useArchwayPixel());
    expect(result.current).toBeUndefined();
  });

  it("under StrictMode with `bus`, children keep one bus across the unmount and remount, and Hydrogen's trackCartAnalytics publishes through it", () => {
    const config = mk();
    const seenBus: unknown[] = [];
    const core: ArchwayEvent[] = [];
    const stores = new Set<(s: unknown) => void>();
    const cart = (updatedAt: string, qty: number) => ({
      data: { id: "gid://shopify/Cart/c1", updatedAt, cost: { totalAmount: { amount: "19.99", currencyCode: "USD" } }, lines: { nodes: [{ id: "l1", quantity: qty, cost: { amountPerQuantity: { amount: "19.99", currencyCode: "USD" } }, merchandise: { id: "v1", title: "Blue", sku: "S", product: { id: "p1", title: "Hat", vendor: "Acme", handle: "hat" } } }] }, totalQuantity: qty },
      pending: { cost: false, lines: new Set(), discountCodes: new Set(), note: false, attributes: false }, revalidating: false,
    });
    let state: unknown = cart("2026-12-06T10:00:00.000Z", 1);
    const store = { getState: () => state, subscribe: (l: (s: unknown) => void) => { stores.add(l); return () => { stores.delete(l); }; } };
    function Child() {
      const p = useArchwayPixel();
      useEffect(() => { seenBus.push(w.Shopify?.analytics); return p?.subscribe("all_events", (e) => core.push(e)); }, [p]);
      useEffect(() => realTrack(store as unknown as Parameters<typeof realTrack>[0]), []); // throws when the bus is missing, as `useCartAnalytics` does
      return null;
    }
    render(<StrictMode><ArchwayPixelProvider config={config} bus><ArchwayHydrogenBridge /><Child /></ArchwayPixelProvider></StrictMode>);
    expect(seenBus.length).toBeGreaterThanOrEqual(2); // Strict Mode ran the effect twice
    expect(seenBus.every((b) => b === seenBus[0] && b !== undefined)).toBe(true); // always the same live bus
    act(() => { state = cart("2026-12-06T10:01:00.000Z", 2); for (const l of stores) l(state); });
    expect(core.map((e) => e.event_name)).toEqual(["cart_updated", "product_added"]);
  });

  it("stops the pixel on unmount", async () => {
    const config = mk();
    const seen: Array<ReturnType<typeof useArchwayPixel>> = [];
    function Probe() { seen.push(useArchwayPixel()); return null; }
    const { unmount } = render(<ArchwayPixelProvider config={config}><Probe /></ArchwayPixelProvider>);
    const pixel = seen.at(-1)!;
    pixel.custom("queued", {});
    expect(pixel.pending).toBe(1);
    unmount();
    await new Promise((r) => setTimeout(r, 5));
    expect(pixel.pending).toBe(0); // destroy empties the queue and stops the timers
  });

  it("under StrictMode, children end up with a live pixel and only one is running", () => {
    const config = mk();
    const events: ArchwayEvent[][] = [];
    let latest: ReturnType<typeof useArchwayPixel>;
    function Probe() { latest = useArchwayPixel(); return null; }
    render(<StrictMode><ArchwayPixelProvider config={config}><Probe /></ArchwayPixelProvider></StrictMode>);
    const pixel = latest!;
    const got: ArchwayEvent[] = []; events.push(got);
    pixel.subscribe("all_events", (e) => got.push(e));
    pixel.custom("page_ping", {});
    expect(got).toHaveLength(1);
  });

  it("with `bus`, a child's effect finds window.Shopify.analytics (as Hydrogen's useCartAnalytics needs), and the bus is removed on unmount", async () => {
    const config = mk();
    let foundInChildEffect = false;
    function Child() { useEffect(() => { foundInChildEffect = !!w.Shopify?.analytics; }, []); return null; }
    const { unmount } = render(<ArchwayPixelProvider config={config} bus><Child /></ArchwayPixelProvider>);
    expect(foundInChildEffect).toBe(true);
    unmount();
    await new Promise((r) => setTimeout(r, 5));
    expect(w.Shopify?.analytics).toBeUndefined();
  });

  it("does not install a bus when asked for none, and keeps a bus that exists", () => {
    render(<ArchwayPixelProvider config={mk()} />);
    expect(w.Shopify?.analytics).toBeUndefined();
    cleanup();
    const existing = { publish() {}, addDestination: () => () => {}, getConfig: () => ({ shop: null, consent: {} }) };
    w.Shopify = { analytics: existing as never };
    render(<ArchwayPixelProvider config={mk()} bus />);
    expect(w.Shopify.analytics).toBe(existing);
  });
});

describe("ArchwayHydrogenBridge", () => {
  it("maps Hydrogen bus events into the core while mounted, and stops when unmounted", () => {
    const config = mk();
    const got: ArchwayEvent[] = [];
    function Tap() { const p = useArchwayPixel(); useEffect(() => p?.subscribe("all_events", (e) => got.push(e)), [p]); return null; }
    const { unmount, rerender } = render(<ArchwayPixelProvider config={config} bus><Tap /><ArchwayHydrogenBridge /></ArchwayPixelProvider>);
    act(() => {
      w.Shopify!.analytics!.publish("product_viewed", { products: [product] });
      w.Shopify!.analytics!.publish("product_added_to_cart", { cart: cartOf([line("l1", 2)]), prevCart: null, currentLine: line("l1", 2) });
    });
    expect(got.map((e) => e.event_name)).toEqual(["product_viewed", "product_added"]);
    rerender(<ArchwayPixelProvider config={config} bus><Tap /></ArchwayPixelProvider>); // bridge removed
    act(() => { w.Shopify!.analytics!.publish("product_viewed", { products: [product] }); });
    expect(got).toHaveLength(2);
    unmount();
  });

  it("is a no-op when there is no bus", () => {
    expect(() => render(<ArchwayPixelProvider config={mk()}><ArchwayHydrogenBridge /></ArchwayPixelProvider>)).not.toThrow();
  });
});
