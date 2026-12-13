import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, manualConsent, NO_CONSENT, staticConsent } from "../src/index.ts";
import type { ConsentSnapshot } from "../src/index.ts";
import { installAnalyticsBus } from "../src/hydrogen/index.ts";
import type { BusDestination, BusEventName, HydrogenBus, InstalledBus } from "../src/hydrogen/index.ts";
import { cartOf, line, product } from "./support/hydrogen-payloads.ts";

type W = { Shopify?: { analytics?: unknown; [k: string]: unknown } };
const w = window as unknown as W;
const yes: ConsentSnapshot = { decided: true, categories: ALL_CONSENT, source: "static" };
const no: ConsentSnapshot = { decided: true, categories: NO_CONSENT, source: "static" };
const open: ConsentSnapshot = { decided: false, categories: NO_CONSENT, source: "unknown" };
let installed: InstalledBus | undefined;
const install = (o: Parameters<typeof installAnalyticsBus>[0] = {}) => (installed = installAnalyticsBus({ consent: staticConsent(true), ...o }));

type Seen = { event: string; payload: Record<string, unknown> };
const spy = (name = "spy", events: BusEventName[] = ["page_viewed", "product_viewed", "cart_viewed", "cart_updated"]) => {
  const seen: Seen[] = [];
  const destination: BusDestination = { name, setup: ({ subscribe }) => { const off = events.map((e) => subscribe(e, (payload) => seen.push({ event: e, payload: payload as unknown as Record<string, unknown> }))); return () => { for (const o of off) o(); }; } };
  return { seen, destination };
};
const publish = (bus: HydrogenBus, e: string, p?: unknown) => (bus.publish as (e: string, p?: unknown) => void)(e, p);

beforeEach(() => { delete w.Shopify; history.replaceState({}, "", "/products/hat"); });
afterEach(() => { installed?.destroy(); installed = undefined; delete w.Shopify; });

describe("installAnalyticsBus", () => {
  it("installs window.Shopify.analytics with publish, addDestination and getConfig", () => {
    const { bus, installed: fresh } = install();
    expect(fresh).toBe(true);
    expect(w.Shopify!.analytics).toBe(bus);
    expect(Object.keys(bus).sort()).toEqual(["addDestination", "getConfig", "publish"]);
  });

  it("keeps a bus that is already there, and does not replace window.Shopify", () => {
    const existing = { publish() {}, addDestination: () => () => {}, getConfig: () => ({ shop: null, consent: {} }) };
    w.Shopify = { analytics: existing, other: 1 };
    const r = install();
    expect(r.installed).toBe(false);
    expect(r.bus).toBe(existing);
    expect(w.Shopify.analytics).toBe(existing);
    expect(w.Shopify.other).toBe(1);
    r.destroy();
    expect(w.Shopify.analytics).toBe(existing); // not ours to remove
  });

  it("makes no request and loads no script", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const beacon = vi.fn(); Object.defineProperty(navigator, "sendBeacon", { value: beacon, configurable: true });
    const scripts = document.querySelectorAll("script").length;
    const { bus } = install({ shop: { channel: "headless", shopId: "1" } });
    publish(bus, "page_viewed", {});
    bus.addDestination(spy().destination);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(beacon).not.toHaveBeenCalled();
    expect(document.querySelectorAll("script").length).toBe(scripts);
    fetchSpy.mockRestore();
  });

  it("fills the current URL on view events, and keeps one the caller gave; fills the shop as a Shop GID when absent", () => {
    const { bus } = install({ shop: { channel: "headless", shopId: "68817551" } });
    const { seen, destination } = spy();
    bus.addDestination(destination);
    publish(bus, "page_viewed", {});
    publish(bus, "page_viewed", { url: "https://other.example/x" });
    publish(bus, "cart_updated", { cart: cartOf([]), prevCart: null });
    publish(bus, "product_viewed", { products: [product], shop: null });
    expect(seen.map((s) => s.payload.url)).toEqual(["http://localhost:3000/products/hat", "https://other.example/x", undefined, "http://localhost:3000/products/hat"]);
    expect(seen[0]!.payload.shop).toEqual({ channel: "headless", shopId: "gid://shopify/Shop/68817551" });
    expect(seen[3]!.payload.shop).toBeNull(); // given explicitly as null: kept
    expect(bus.getConfig().shop).toEqual({ channel: "headless", shopId: "gid://shopify/Shop/68817551" });
  });

  it("holds events until the visitor allows analytics, then delivers them in order", () => {
    const consent = manualConsent(open);
    const { bus } = install({ consent });
    const { seen, destination } = spy();
    bus.addDestination(destination);
    publish(bus, "page_viewed", { n: 1 }); publish(bus, "cart_viewed", { cart: null, n: 2 });
    expect(seen).toEqual([]);
    consent.set(yes);
    expect(seen.map((s) => [s.event, s.payload.n])).toEqual([["page_viewed", 1], ["cart_viewed", 2]]);
    publish(bus, "page_viewed", { n: 3 });
    expect(seen.map((s) => s.payload.n)).toEqual([1, 2, 3]);
  });

  it("replays to a destination added later, once, and not what it already saw", () => {
    const { bus } = install();
    publish(bus, "page_viewed", { n: 1 });
    const a = spy("a");
    const off = bus.addDestination(a.destination);
    expect(a.seen.map((s) => s.payload.n)).toEqual([1]);
    off();
    publish(bus, "page_viewed", { n: 2 });
    bus.addDestination(a.destination);
    expect(a.seen.map((s) => s.payload.n)).toEqual([1, 2]);
    const b = spy("b");
    bus.addDestination(b.destination);
    expect(b.seen.map((s) => s.payload.n)).toEqual([1, 2]);
  });

  it("keeps the last 500 events", () => {
    const { bus } = install();
    for (let i = 0; i < 520; i++) publish(bus, "page_viewed", { n: i });
    const { seen, destination } = spy();
    bus.addDestination(destination);
    expect(seen).toHaveLength(500);
    expect(seen[0]!.payload.n).toBe(20);
    expect(seen.at(-1)!.payload.n).toBe(519);
  });

  it("a buffer size can be set", () => {
    const { bus } = install({ bufferSize: 3 });
    for (let i = 0; i < 5; i++) publish(bus, "page_viewed", { n: i });
    const { seen, destination } = spy();
    bus.addDestination(destination);
    expect(seen.map((s) => s.payload.n)).toEqual([2, 3, 4]);
  });

  it("clears the buffer and records nothing when consent completes without analytics; a later yes records again", () => {
    const consent = manualConsent(open);
    const { bus } = install({ consent });
    publish(bus, "page_viewed", { n: 1 });
    consent.set(no);
    publish(bus, "page_viewed", { n: 2 });
    const { seen, destination } = spy();
    bus.addDestination(destination);
    consent.set(yes);
    expect(seen).toEqual([]); // nothing was kept
    publish(bus, "page_viewed", { n: 3 });
    expect(seen.map((s) => s.payload.n)).toEqual([3]);
  });

  it("a destination with a failing callback does not stop the others; the error is rethrown from a microtask, not logged", () => {
    const { bus } = install();
    const queued: Array<() => void> = [];
    const qm = vi.spyOn(globalThis, "queueMicrotask").mockImplementation((f) => { queued.push(f); });
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    bus.addDestination({ name: "bad", setup: ({ subscribe }) => { subscribe("page_viewed", () => { throw new Error("boom"); }); } });
    const ok = spy("ok");
    bus.addDestination(ok.destination);
    publish(bus, "page_viewed", {});
    expect(ok.seen).toHaveLength(1);
    expect(queued).toHaveLength(1);
    expect(() => queued[0]!()).toThrow("boom");
    expect(consoleSpy).not.toHaveBeenCalled();
    qm.mockRestore(); consoleSpy.mockRestore();
  });

  it("ignores a second destination of the same name and an unknown event, and unsubscribes on cleanup", () => {
    const { bus } = install();
    const a = spy("same"), b = spy("same");
    const offA = bus.addDestination(a.destination);
    bus.addDestination(b.destination);
    publish(bus, "not_an_event", {});
    publish(bus, "page_viewed", {});
    expect([a.seen.length, b.seen.length]).toEqual([1, 0]);
    offA();
    publish(bus, "page_viewed", {});
    expect(a.seen).toHaveLength(1);
  });

  it("delivers a cleanup from an async setup, and runs it on removal", async () => {
    const { bus } = install();
    const cleanup = vi.fn();
    const off = bus.addDestination({ name: "async", setup: async () => cleanup });
    await Promise.resolve(); await Promise.resolve();
    off();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });

  it("an event published inside a callback is delivered in order, once", () => {
    const { bus } = install();
    const order: number[] = [];
    bus.addDestination({ name: "re", setup: ({ subscribe }) => { subscribe("page_viewed", (p) => { const n = (p as unknown as { n: number }).n; order.push(n); if (n === 1) publish(bus, "page_viewed", { n: 2 }); }); } });
    publish(bus, "page_viewed", { n: 1 });
    expect(order).toEqual([1, 2]);
  });

  it("getTrackingValues gives the pixel's ids only while analytics is allowed", () => {
    const { bus } = install({ pixel: { clientId: "client-1", sessionId: "session-1" } });
    const got: unknown[] = [];
    bus.addDestination({ name: "t", setup: ({ subscribe }) => { subscribe("page_viewed", (_p, ctx) => got.push(ctx.getTrackingValues())); } });
    publish(bus, "page_viewed", {});
    expect(got).toEqual([{ uniqueToken: "client-1", visitToken: "session-1" }]);
  });

  it("destroy removes the bus, stops delivery and runs cleanups", () => {
    const r = install();
    const cleanup = vi.fn();
    const { seen } = spy();
    r.bus.addDestination({ name: "d", setup: ({ subscribe }) => { subscribe("page_viewed", () => seen.push({ event: "x", payload: {} })); return cleanup; } });
    r.destroy();
    expect(w.Shopify!.analytics).toBeUndefined();
    expect(cleanup).toHaveBeenCalledTimes(1);
    publish(r.bus, "page_viewed", {});
    expect(seen).toHaveLength(0);
  });

  it("works with the real storefront call shape: a cart line event", () => {
    const { bus } = install();
    const { seen, destination } = spy("c", ["product_added_to_cart"]);
    bus.addDestination(destination);
    publish(bus, "product_added_to_cart", { cart: cartOf([line("l1", 1)]), prevCart: null, currentLine: line("l1", 1) });
    expect(seen).toHaveLength(1);
  });
});
