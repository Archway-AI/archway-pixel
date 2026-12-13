import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createCmp } from "../src/cmp.ts";
import { createBannerController } from "../src/banner/controller.ts";
import { mountBanner } from "../src/banner/dom.ts";
import { reset, setGpc } from "./helpers.ts";

const msgs = { saved: "saved", withdrawn: "withdrawn", opened: "opened" };
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!;
const click = (action: string) => dialog().querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
const key = (k: string, shiftKey = false) => document.dispatchEvent(new KeyboardEvent("keydown", { key: k, shiftKey, bubbles: true, cancelable: true }));
const text = { title: "Shop privacy", description: "We use cookies.", acceptAll: "Accept everything", categories: { marketing: { label: "Ads" } } };

describe("banner controller", () => {
  beforeEach(reset);
  afterEach(reset);

  it("opens the first layer in opt-in regions and stays closed in opt-out regions", () => {
    expect(createBannerController(createCmp({ region: "DE" }), msgs).getState().view).toBe("first-layer");
    reset();
    expect(createBannerController(createCmp({ region: "US-CA" }), msgs).getState().view).toBe("closed");
  });

  it("walks closed / first-layer / preferences through every action", () => {
    const cmp = createCmp({ region: "DE" });
    const c = createBannerController(cmp, msgs);
    c.dispatch({ type: "escape" });
    expect(c.getState().view).toBe("first-layer"); // Escape never dismisses the first layer
    c.dispatch({ type: "customize" });
    expect(c.getState().view).toBe("preferences");
    c.dispatch({ type: "escape" });
    expect(c.getState().view).toBe("first-layer");
    c.dispatch({ type: "customize" });
    c.dispatch({ type: "toggle", category: "analytics", value: true });
    c.dispatch({ type: "toggle", category: "marketing", value: true });
    c.dispatch({ type: "save" });
    expect(c.getState()).toMatchObject({ view: "closed", announcement: "saved" });
    expect(cmp.getState().choice).toEqual({ analytics: true, marketing: true, preferences: false, saleOfData: true }); // sale of data follows marketing in opt-in regions
    c.dispatch({ type: "reopen" });
    expect(c.getState()).toMatchObject({ view: "preferences", draft: { analytics: true, marketing: true } });
    c.dispatch({ type: "escape" });
    expect(c.getState().view).toBe("closed");
    c.dispatch({ type: "reopen" });
    c.dispatch({ type: "withdraw" });
    expect(cmp.getState()).toMatchObject({ action: "withdraw", consentScope: "denied" });
    c.dispatch({ type: "reopen" });
    c.dispatch({ type: "acceptAll" });
    expect(cmp.getState().consentScope).toBe("marketing");
    c.dispatch({ type: "reopen" });
    c.dispatch({ type: "rejectAll" });
    expect(cmp.getState().action).toBe("reject_all");
  });
});

describe("DOM banner", () => {
  beforeEach(reset);
  afterEach(reset);

  it("renders an accessible modal dialog with text and links from config", () => {
    mountBanner(createCmp({ region: "DE" }), { text, links: [{ label: "Privacy policy", href: "/policies/privacy-policy" }] });
    const d = dialog();
    expect(d.getAttribute("aria-modal")).toBe("true");
    expect(document.getElementById(d.getAttribute("aria-labelledby")!)!.textContent).toBe("Shop privacy");
    expect(document.getElementById(d.getAttribute("aria-describedby")!)!.textContent).toBe("We use cookies.");
    expect(d.querySelector('a[href="/policies/privacy-policy"]')!.textContent).toBe("Privacy policy");
    expect([...d.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Accept everything", "Reject all", "Customize choices"]);
    expect(d.contains(document.activeElement)).toBe(true);
    expect(document.querySelector('[role="status"][aria-live="polite"]')).not.toBeNull();
  });

  it("uses labelled switches, traps focus, Escape closes preferences only, and focus returns to the opener", () => {
    const outside = document.createElement("button");
    outside.textContent = "page";
    document.body.append(outside);
    const cmp = createCmp({ region: "DE" });
    const banner = mountBanner(cmp, { text });
    click("customize");
    const switches = [...dialog().querySelectorAll<HTMLInputElement>('input[type="checkbox"][role="switch"]')];
    expect(switches.map((s) => document.querySelector(`label[for="${s.id}"]`)!.textContent)).toEqual(["Necessary", "Analytics", "Ads", "Preferences"]);
    expect(switches[0]!.disabled && switches[0]!.checked).toBe(true);
    const focusables = [...dialog().querySelectorAll<HTMLElement>("button, input:not([disabled])")];
    focusables.at(-1)!.focus();
    key("Tab");
    expect(document.activeElement).toBe(focusables[0]);
    key("Tab", true);
    expect(document.activeElement).toBe(focusables.at(-1));
    key("Escape");
    expect(dialog().dataset.layer).toBe("first-layer");
    key("Escape");
    expect(dialog().hidden).toBe(false);
    click("rejectAll");
    expect(dialog().hidden).toBe(true);
    expect(document.querySelector('[role="status"]')!.textContent).toBe("Privacy choices saved.");
    outside.focus();
    banner.openPreferences();
    expect(dialog().dataset.layer).toBe("preferences");
    key("Escape");
    expect(dialog().hidden).toBe(true);
    expect(document.activeElement).toBe(outside);
  });

  it("toggling keeps focus on the switch and saving publishes the choice", () => {
    const cmp = createCmp({ region: "GB" });
    mountBanner(cmp);
    click("customize");
    const analytics = dialog().querySelector<HTMLInputElement>('[data-category="analytics"] input')!;
    analytics.focus();
    analytics.click();
    expect(document.activeElement).toBe(analytics);
    click("save");
    expect(cmp.getState()).toMatchObject({ consentScope: "analytics", action: "custom" });
  });

  it("shows a Shopify-style 'Your privacy choices' control in opt-out regions, with sale of data and the GPC notice", () => {
    setGpc(true);
    mountBanner(createCmp({ region: "US-CA" }));
    expect(dialog().hidden).toBe(true);
    const reopen = document.querySelector<HTMLButtonElement>("[data-archway-cmp-reopen]")!;
    expect(reopen.hidden).toBe(false);
    expect(reopen.textContent).toBe("Your privacy choices");
    reopen.focus();
    reopen.click();
    expect(dialog().dataset.layer).toBe("preferences");
    expect(dialog().querySelector('[data-category="saleOfData"] input')).not.toBeNull();
    expect(dialog().querySelector(".archway-cmp-gpc")).not.toBeNull();
    key("Escape");
    expect(document.activeElement).toBe(reopen);
  });

  it("ships a stylesheet themed only by CSS variables, with reduced-motion support", () => {
    const css = readFileSync(resolve(process.cwd(), "src/banner/archway-cmp.css"), "utf8");
    for (const v of ["--archway-cmp-surface", "--archway-cmp-text", "--archway-cmp-accent", "--archway-cmp-radius", "--archway-cmp-font"]) expect(css).toContain(v);
    expect(css).toContain("prefers-reduced-motion: reduce");
    const [variables, ...rules] = css.split("}");
    expect(variables).toContain("--archway-cmp-surface: #ffffff");
    expect(rules.join("}")).not.toMatch(/#[0-9a-f]{3,6}\b/i); // colours only through the variables
  });
});
