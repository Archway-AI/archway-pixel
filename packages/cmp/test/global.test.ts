import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCmp } from "../src/instance.ts";
import { reset, w } from "./helpers.ts";

function script(attrs: Record<string, string>) {
  const s = document.createElement("script");
  for (const [k, v] of Object.entries(attrs)) s.setAttribute(k, v);
  document.head.append(s);
  Object.defineProperty(document, "currentScript", { configurable: true, get: () => s });
  return s;
}

describe("ArchwayCMP global", () => {
  beforeEach(() => { reset(); vi.resetModules(); getCmp()?.destroy(); });
  afterEach(() => { getCmp()?.destroy(); Object.defineProperty(document, "currentScript", { configurable: true, get: () => null }); reset(); });

  it("auto-inits from data attributes on its script tag", async () => {
    script({ "data-policy-revision": "2026-12", "data-region": "DE", "data-shop": "s.myshopify.com", "data-privacy-policy-url": "/policies/privacy-policy", "data-shopify-forward": "true", "data-config": '{"tenant":"t1","banner":{"text":{"title":"Hi"}}}' });
    const g = await import("../src/global.ts");
    const cmp = g.getCmp()!;
    expect(cmp.config).toMatchObject({ policyRevision: "2026-12", region: "DE", shop: "s.myshopify.com", tenant: "t1", shopify: { forward: true } });
    expect(document.querySelector('[role="dialog"] a[href="/policies/privacy-policy"]')).not.toBeNull();
    expect(document.querySelector('[role="dialog"] h2')!.textContent).toBe("Hi");
    expect((w.Shopify!.customerPrivacy as { archwayCmp: boolean }).archwayCmp).toBe(true);
    expect(g.init({})).toBe(cmp); // idempotent
  });

  it("does not auto-init without config attributes, and ArchwayCMP.init works by hand", async () => {
    script({});
    const g = await import("../src/global.ts");
    expect(g.getCmp()).toBeNull();
    const cmp = g.init({ region: "US-CA", banner: false });
    expect(document.querySelector("[data-archway-cmp]")).toBeNull();
    expect(cmp.getState().consentScope).toBe("marketing");
    expect(g.version).toBe("1.0.0");
  });

  it("data-auto-init=false and data-banner=false are honoured", async () => {
    script({ "data-policy-revision": "1", "data-auto-init": "false" });
    const g = await import("../src/global.ts");
    expect(g.getCmp()).toBeNull();
    expect(g.configFromScript(script({ "data-shop": "x", "data-banner": "false" })).banner).toBe(false);
  });
});
