// Review M3: the taxonomy is closed. `track` takes the spec's names only; a custom event goes through `custom`; amounts and currencies are checked in the browser,
// and an invalid event is dropped alone. The browser checks are hand-written (zod stays out of the bundle), so this file holds them to the zod schema.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createPixel, EVENT_NAMES, ISO_4217, staticConsent } from "../src/index.ts";
import type { ArchwayBatch, Pixel } from "../src/index.ts";
import { Event, EVENT_PROPERTIES } from "../src/spec/schema.ts";
import { customProblem, trackProblem } from "../src/spec/validate.ts";
import type { Transport } from "../src/transport.ts";

let sent: ArchwayBatch[];
const transport: Transport = async (_u, body) => { sent.push(JSON.parse(body)); return "ok"; };
const uuid = (() => { let n = 0; return () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`; })();
let pixels: Pixel[] = [];
const make = (over: Partial<Parameters<typeof createPixel>[0]> = {}) => { const p = createPixel({ collector: "/c", consent: staticConsent(true), transport, newId: uuid, flushMs: 60_000, batchSize: 100, ...over }); pixels.push(p); return p; };
const names = () => sent.flatMap((b) => b.events.map((e) => e.event_name));
const product = { product_id: "p1", price_minor: 1999, quantity: 1 };
beforeEach(() => { sent = []; localStorage.clear(); document.cookie.split(";").forEach((c) => { document.cookie = `${c.split("=")[0]!.trim()}=; Max-Age=0; Path=/`; }); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; vi.restoreAllMocks(); });

describe("the name list is the schema's", () => {
  it("EVENT_NAMES is exactly the documented families in schema.ts", () => {
    expect([...EVENT_NAMES].sort()).toEqual(Object.keys(EVENT_PROPERTIES).sort());
  });
});

describe("track takes documented names only", () => {
  it("drops a misspelled name instead of sending it as a custom event, and the rest of the batch goes", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const p = make({ environment: "test" });
    p.page();
    (p.track as unknown as (n: string, x: object) => unknown)("purchase_observd", { currency: "USD", value_minor: 100 });
    p.track("product_viewed", { product, currency: "USD" });
    await p.flush();
    expect(names()).toEqual(["page_view", "product_viewed"]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/purchase_observd.*pixel\.custom/);
  });

  it("warns in dev mode only: silent for a production pixel unless debug is on", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (make().track as unknown as (n: string, x: object) => unknown)("nope", {});
    expect(warn).not.toHaveBeenCalled();
    (make({ debug: true }).track as unknown as (n: string, x: object) => unknown)("nope", {});
    expect(warn).toHaveBeenCalledTimes(1);
    (make({ environment: "preview", debug: false }).track as unknown as (n: string, x: object) => unknown)("nope", {});
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("returns the refused event without queueing, numbering or publishing it", () => {
    const p = make();
    const heard: string[] = [];
    p.subscribe("all_events", (e) => heard.push(e.event_name));
    const refused = (p.track as unknown as (n: string, x: object) => { sequence: number })("nope", {});
    expect(refused.sequence).toBe(0);
    expect(p.pending).toBe(0);
    expect(heard).toEqual([]);
    expect(p.page().sequence).toBe(1);
  });
});

describe("amounts and currencies are checked in the browser", () => {
  const bad: [string, string, object][] = [
    ["a string amount", "purchase_observed", { conversion_key: "order:1", order_id: "1", currency: "USD", value_minor: "12.50", products: [] }],
    ["a fractional amount", "purchase_observed", { conversion_key: "order:1", order_id: "1", currency: "USD", value_minor: 19.99, products: [] }],
    ["a negative amount", "cart_viewed", { currency: "USD", value_minor: -1, products: [] }],
    ["a lower-case currency", "purchase_observed", { conversion_key: "order:1", order_id: "1", currency: "usd", value_minor: 1250, products: [] }],
    ["a made-up currency", "cart_viewed", { currency: "ZZZ", value_minor: 100, products: [] }],
    ["a fractional product price", "product_viewed", { product: { product_id: "p", price_minor: 1.5 }, currency: "USD" }],
    ["a fractional price inside products", "cart_viewed", { currency: "USD", value_minor: 100, products: [{ product_id: "p", price_minor: 0.5 }] }],
    ["an infinite amount", "cart_viewed", { currency: "USD", value_minor: Infinity, products: [] }],
  ];
  const good: [string, string, object][] = [
    ["a purchase", "purchase_observed", { conversion_key: "order:1", order_id: "1", currency: "USD", value_minor: 1250, products: [{ product_id: "p", price_minor: 1250, quantity: 1 }] }],
    ["a zero-decimal currency", "cart_viewed", { currency: "JPY", value_minor: 1500, products: [] }],
    ["an event with no money", "form_submitted", { form_id: "f" }],
  ];
  const envelope = () => {
    const p = make();
    const e = p.custom("shape", {});
    p.destroy();
    return e;
  };

  it.each(bad)("drops %s, and zod rejects the same event", (_label, name, props) => {
    expect(trackProblem(name, props)).not.toBeNull();
    expect(Event.safeParse({ ...envelope(), event_name: name, properties: props }).success).toBe(false);
  });
  it.each(good)("takes %s, and zod accepts the same event", (_label, name, props) => {
    expect(trackProblem(name, props)).toBeNull();
    expect(Event.safeParse({ ...envelope(), event_name: name, properties: props }).success).toBe(true);
  });

  it("drops only the invalid events: 3 good and 1 bad leave 3", async () => {
    const p = make();
    p.track("product_viewed", { product, currency: "USD" });
    (p.track as unknown as (n: string, x: object) => unknown)("cart_viewed", { currency: "usd", value_minor: 100, products: [] });
    p.track("cart_viewed", { currency: "USD", value_minor: 1999, products: [product] });
    p.track("lead_submitted", { currency: "EUR", value_minor: 500 });
    await p.flush();
    expect(names()).toEqual(["product_viewed", "cart_viewed", "lead_submitted"]);
  });

  it("every ISO code passes the browser check and the schema", () => {
    for (const code of ISO_4217) expect(trackProblem("cart_viewed", { currency: code, value_minor: 1, products: [] })).toBeNull();
    expect(new Set(ISO_4217).size).toBe(ISO_4217.length);
    expect(ISO_4217).toHaveLength(164);
  });

  it("takes the withdrawn codes Shopify's CurrencyCode still lists, and refuses funds, metals and the non-ISO names in that enum", () => {
    for (const code of ["ANG", "BGN", "BYR", "HRK", "LTL", "LVL", "SLL", "STD", "VEF"]) expect(trackProblem("cart_viewed", { currency: code, value_minor: 1, products: [] })).toBeNull();
    for (const code of ["XAU", "XXX", "CFA", "CFP", "NIS", "JEP", "KID", "USN"]) expect(trackProblem("cart_viewed", { currency: code, value_minor: 1, products: [] })).not.toBeNull();
  });
});

describe("custom events go through custom()", () => {
  it("sends a custom event with free-form properties, which satisfies the schema", async () => {
    const p = make();
    const e = p.custom("my_app:thing", { anything: { goes: 1.5 } });
    await p.flush();
    expect(names()).toEqual(["my_app:thing"]);
    expect(Event.safeParse(e).success).toBe(true);
  });

  it("refuses a documented name, a bad name, and a long name; each is dropped alone", async () => {
    const p = make();
    p.custom("purchase_observed", { currency: "USD" });
    p.custom("9starts-with-a-digit", {});
    p.custom("x".repeat(65), {});
    p.custom("has space", {});
    p.custom("fine_one", {});
    await p.flush();
    expect(names()).toEqual(["fine_one"]);
    expect(customProblem("purchase_observed")).toMatch(/track/);
  });

  it("the schema closes the taxonomy: a documented name must carry its documented properties, and the custom pattern excludes documented names", () => {
    const e = { ...make().custom("shape", {}) };
    expect(Event.safeParse({ ...e, event_name: "purchase_observed", properties: { anything: 1 } }).success).toBe(false);
    expect(Event.safeParse({ ...e, event_name: "product_viewed", properties: { product: { product_id: "p" } } }).success).toBe(true);
    const json = z.toJSONSchema(Event, { target: "draft-2020-12" });
    expect(JSON.stringify(json)).toContain("(?!(?:product_viewed|");
    expect(Event.safeParse({ ...e, event_name: "no spaces allowed" }).success).toBe(false);
  });
});
