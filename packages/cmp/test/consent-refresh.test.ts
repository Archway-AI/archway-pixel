import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createCmp } from "../src/index.ts";
import { reset } from "./helpers.ts";

const open = () => createCmp({ region: "US-CA", google: false, shopify: { install: false } }, window);

beforeEach(() => reset());
afterEach(() => reset());

describe("two instances that share the consent cookie", () => {
  it("one instance sees the answer the other saved, at its next read", () => {
    const a = open(), b = open();
    a.acceptAll();
    expect(b.getState().categories.analytics).toBe(true);
    a.withdraw();
    expect(b.getState().categories.analytics).toBe(false);
    expect(b.getState().categories.marketing).toBe(false);
    b.save({ analytics: true });
    expect(a.getState().categories.analytics).toBe(true);
    a.destroy(); b.destroy();
  });

  it("the Shopify-compatible reader of one instance sees the answer the other saved", () => {
    const a = createCmp({ region: "US-CA", google: false }, window);
    const b = createCmp({ region: "US-CA", google: false, shopify: { install: false } }, window);
    const native = (window as unknown as { Shopify?: { customerPrivacy?: { analyticsProcessingAllowed(): boolean } } }).Shopify?.customerPrivacy;
    b.acceptAll();
    expect(native?.analyticsProcessingAllowed()).toBe(true);
    b.withdraw();
    expect(native?.analyticsProcessingAllowed()).toBe(false);
    a.destroy(); b.destroy();
  });

  it("an instance that saved keeps its own action and source when it reads its own cookie", () => {
    const a = open();
    a.acceptAll({ source: "banner" });
    a.getState();
    expect(a.getState().action).toBe("accept_all");
    expect(a.getState().source).toBe("banner");
    a.destroy();
  });
});
