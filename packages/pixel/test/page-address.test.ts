import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ALL_CONSENT, createPixel, manualConsent } from "../src/index.ts";
import type { ArchwayBatch, ArchwayEvent, Pixel } from "../src/index.ts";
import { toGa4 } from "../src/ga4.ts";
import { createInAppEvaluator } from "../src/in-app.ts";
import { localPath, markMoved } from "../src/provenance.ts";
import { engineEncoder } from "../src/shopify/engine.ts";

const yes = { decided: true, categories: ALL_CONSENT, source: "cmp" } as const;
let sent: ArchwayEvent[] = [];
let pixels: Pixel[] = [];
let n = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const make = () => {
  const transport = async (_u: string, body: string) => { sent.push(...(JSON.parse(body) as ArchwayBatch).events); return "ok" as const; };
  const p = createPixel({ collector: "/api/collect", flushMs: 60_000, transport, newId: uuid, consent: manualConsent(yes) });
  pixels.push(p);
  return p;
};
const go = (path: string) => history.replaceState({}, "", path);

beforeEach(() => { n = 0; sent = []; localStorage.clear(); document.title = ""; go("/"); });
afterEach(() => { pixels.forEach((p) => p.destroy()); pixels = []; });

const SECRET = "tok3n-9f8e7d";
describe("the page address that leaves the pixel", () => {
  it.each([
    [`/account/reset/12345/${SECRET}`, "/account"],
    [`/account/activate/12345/${SECRET}`, "/account"],
    [`/orders/${SECRET}`, "/orders"],
    [`/6789/orders/${SECRET}`, "/6789/orders"],
    [`/6789/checkouts/${SECRET}/thank-you`, "/6789/checkouts"],
    [`/checkouts/cn/${SECRET}`, "/checkouts"],
    [`/cart/c/${SECRET}`, "/cart"],
    [`/en-us/account/reset/12345/${SECRET}`, "/en-us/account"],
    [`/fr/6789/orders/${SECRET}`, "/fr/6789/orders"],
    [`/en-us/cart/c/${SECRET}`, "/en-us/cart"],
  ])("%s is sent as %s, and the page view still counts", async (path, kept) => {
    const p = make();
    const seen: ArchwayEvent[] = [];
    p.subscribe("all_events", (e) => seen.push(e));
    go(path);
    document.title = `Order #1001 ${SECRET}`;
    const e = p.page();
    expect(e.context.page_path).toBe(kept);
    expect(e.context.page_title).toBeUndefined();
    await p.flush();
    expect(sent.map((x) => x.event_name)).toEqual(["page_view"]);
    expect(JSON.stringify(sent)).not.toContain(SECRET);
    expect(JSON.stringify(seen)).not.toContain(SECRET);
    expect(JSON.stringify(seen)).not.toContain("Order #1001");
    expect(JSON.stringify(toGa4(e))).not.toContain(SECRET);
  });

  it.each([
    "/products/hat", "/collections/summer", "/pages/about", "/blogs/news/a-post", "/en-us/products/hat", "/fr/collections/all", "/en-us/pages/orders", "/accounting/tips", "/",
  ])("%s is sent whole, with its title", (path) => {
    const p = make();
    go(path);
    document.title = "A page";
    const e = p.page();
    expect(e.context.page_path).toBe(path);
    expect(e.context.page_title).toBe("A page");
  });

  it("every event on the page carries the short path, a track event too", () => {
    const p = make();
    go(`/orders/${SECRET}`);
    const e = p.track("product_viewed", { product: { product_id: "p1" }, currency: "USD" });
    expect(e.context.page_path).toBe("/orders");
    expect(e.context.touch?.landing_path ?? "/orders").toBe("/orders");
  });

  it("an event the pixel refuses carries the short path too", () => {
    const p = make();
    go(`/account/reset/1/${SECRET}`);
    const e = p.identify("");
    expect(e.context.page_path).toBe("/account");
    expect(JSON.stringify(e)).not.toContain(SECRET);
  });

  it("the query string and the fragment never leave, and a cut path has none", () => {
    const p = make();
    go(`/account/reset/1/${SECRET}?key=${SECRET}#${SECRET}`);
    expect(JSON.stringify(p.page())).not.toContain(SECRET);
  });

  it("the Shopify engine body holds the short path, as pathname and href", () => {
    const p = make();
    go(`/6789/checkouts/${SECRET}`);
    const e = p.page();
    const body = engineEncoder({ origin: "https://shop.example" })({ token: "t", sent_at: new Date().toISOString(), consent: e.consent, events: [e] } as unknown as ArchwayBatch);
    const loc = body!.events[0]!.context.document.location;
    expect(loc.pathname).toBe("/6789/checkouts");
    expect(loc.href).toBe("https://shop.example/6789/checkouts");
    expect(JSON.stringify(body)).not.toContain(SECRET);
  });
});

describe("in-app targeting on the real path, kept on the page", () => {
  const campaigns = (glob: string) => ({ campaigns: [{ campaignId: "c1", name: "Orders", priority: 1, triggerRule: { eventName: "page_view", urlGlob: glob }, elements: [], minTriggerIntervalSec: 0, maxImpressions: 5 }] });
  const run = async (glob: string, path: string) => {
    const p = make();
    const shown: string[] = [];
    const ev = createInAppEvaluator({ pixel: p, endpoint: "/v1/in-app/eligible", fetchImpl: (async () => new Response(JSON.stringify(campaigns(glob)), { status: 200 })) as typeof fetch, onDisplay: (c) => shown.push(c.campaignId) });
    await ev.refresh();
    go(path);
    p.page();
    await p.flush();
    ev.destroy();
    return { shown, sent: JSON.stringify(sent) };
  };

  it("a rule for /account/orders* shows on an order page, and the real path is not sent", async () => {
    const r = await run("/account/orders*", `/account/orders/${SECRET}`);
    expect(r.shown).toEqual(["c1"]);
    expect(r.sent).not.toContain(SECRET);
    expect(r.sent).not.toContain("/account/orders");
  });

  it("a rule for /account/orders* does not show on another account page", async () => {
    expect((await run("/account/orders*", `/account/addresses/${SECRET}`)).shown).toEqual([]);
  });

  it("a rule for /products/* still shows on a product page", async () => {
    expect((await run("/products/*", "/products/hat")).shown).toEqual(["c1"]);
  });

  it("the real path follows an event that moves to another session, and is not a field of the event", () => {
    const p = make();
    go(`/orders/${SECRET}`);
    const e = p.page();
    const moved = { ...e };
    markMoved(moved, e);
    expect(localPath(moved)).toBe(`/orders/${SECRET}`);
    expect(localPath(e)).toBe(`/orders/${SECRET}`);
    expect(Object.keys(e)).not.toContain("local_path");
    expect(JSON.stringify(e)).not.toContain(SECRET);
  });
});

describe("nothing else sends the path", () => {
  it("the pixel sends no request of its own beyond the collector", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const p = make();
    go(`/orders/${SECRET}`);
    p.page();
    await p.flush();
    expect(f).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});
