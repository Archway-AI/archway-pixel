// The page test: the pixel and the CMP, built, running in a real browser against a first-party fixture shop.
// The fixture shop (server.mjs) is the collector and the consent-record endpoint; the "edge" region comes from a request header.
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

const SHOPIFY_HOST = /(^|\.)(shopify\.com|shopifysvc\.com|myshopify\.com|shopifycdn\.com|shopifyapps\.com)$/;
type Collected = { body: { consent: Record<string, unknown>; events: { event_id: string; name: string; context: { archway?: Record<string, unknown> } }[] } };

const state = async (page: Page) => (await (await page.request.get("/__state")).json()) as { collected: Collected[]; consents: Record<string, unknown>[] };
const consentCalls = (page: Page) => page.evaluate(() => (window as unknown as { dataLayer: IArguments[] }).dataLayer.map((a) => Array.from(a) as unknown[]).filter((a) => a[0] === "consent"));

test.beforeEach(async ({ request }) => { await request.get("/__reset"); });

/** A browser context for one visitor. It records every request host and aborts any request to a Shopify host, so no test can pass by luck of an unreachable host. */
async function visitor(browser: Browser, headers: Record<string, string>) {
  const context = await browser.newContext({ extraHTTPHeaders: headers });
  const hosts = new Set<string>();
  context.on("request", (r) => hosts.add(new URL(r.url()).hostname));
  await context.route((url) => SHOPIFY_HOST.test(url.hostname), (route) => route.abort());
  const page = await context.newPage();
  return { context, page, shopifyHosts: () => [...hosts].filter((h) => SHOPIFY_HOST.test(h)), close: async () => { expect([...hosts].filter((h) => SHOPIFY_HOST.test(h))).toEqual([]); await context.close(); } };
}

test("opt-in region (Germany): events wait for consent and flush after Accept all; Consent Mode default is denied, then granted; no Shopify host is contacted", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  const page = v.page;
  await page.goto("/");

  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await page.evaluate(() => (window as unknown as { ArchwayPixelShopify: { publish(n: string, d: unknown): void } }).ArchwayPixelShopify.publish("product_viewed", { productVariant: { id: "gid://shopify/ProductVariant/1", title: "Default", sku: "SKU1", image: null, untranslatedTitle: "Default", price: { amount: 19.99, currencyCode: "USD" }, product: { id: "gid://shopify/Product/1", title: "Hat", vendor: "Acme", type: "", url: "/products/hat", untranslatedTitle: "Hat" } } }));
  await page.waitForTimeout(700); // several flush intervals
  expect((await state(page)).collected).toHaveLength(0);
  expect(await page.evaluate(() => document.cookie)).not.toContain("_archway_cid");

  // Consent Mode: the default call came first and denied everything.
  const before = await consentCalls(page);
  expect(before[0]).toMatchObject([ "consent", "default", { ad_storage: "denied", analytics_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" } ]);
  expect(before.some((c) => c[1] === "update")).toBe(false);

  await dialog.getByRole("button", { name: "Accept all" }).click();
  await expect.poll(async () => (await state(page)).collected.length, { timeout: 5000 }).toBeGreaterThan(0);

  const { collected, consents } = await state(page);
  const names = collected.flatMap((c) => c.body.events.map((e) => e.name));
  expect(names).toEqual(expect.arrayContaining(["page_viewed", "product_viewed"]));
  expect(collected[0]!.body.consent).toMatchObject({ analytics: true, marketing: true, sale_of_data: true });
  // The engine takes the same body shape it takes from Shopify's own pixel: names, ids and a token.
  expect(collected[0]!.body).toMatchObject({ token: "fixture-token" });
  expect(new Set(collected.flatMap((c) => c.body.events.map((e) => e.event_id))).size).toBe(names.length);

  const after = await consentCalls(page);
  expect(after.find((c) => c[1] === "update")).toMatchObject([ "consent", "update", { ad_storage: "granted", analytics_storage: "granted", ad_user_data: "granted", ad_personalization: "granted" } ]);

  // The Customer Privacy API is ours, and the consent record reached the configured endpoint.
  const api = await page.evaluate(() => { const p = (window as unknown as { Shopify: { customerPrivacy: Record<string, () => unknown> } }).Shopify.customerPrivacy; return { analytics: p.analyticsProcessingAllowed!(), marketing: p.marketingAllowed!(), banner: p.shouldShowBanner!(), region: p.getRegion!(), visitor: p.currentVisitorConsent!() }; });
  expect(api).toMatchObject({ analytics: true, marketing: true, banner: false, region: "DE" });
  expect(api.visitor).toMatchObject({ analytics: "yes", marketing: "yes" });
  expect(consents.length).toBeGreaterThan(0);
  expect(consents.at(-1)).toMatchObject({ action: "accept_all" });

  await v.close();
});

test("opt-in region: Reject all discards the queue and nothing is ever sent", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "FR" });
  const page = v.page;
  await page.goto("/");
  await page.getByRole("dialog").getByRole("button", { name: "Reject all" }).click();
  await page.waitForTimeout(700);
  expect((await state(page)).collected).toHaveLength(0);
  expect(await page.evaluate(() => (window as unknown as { Shopify: { customerPrivacy: { analyticsProcessingAllowed(): boolean } } }).Shopify.customerPrivacy.analyticsProcessingAllowed())).toBe(false);
  expect((await consentCalls(page)).find((c) => c[1] === "update")).toMatchObject([ "consent", "update", { ad_storage: "denied", analytics_storage: "denied" } ]);
  await v.close();
});

test("GPC in a US opt-out state: analytics is allowed without a prompt, the sale of data is blocked, and Consent Mode withholds ad_user_data", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "US", "x-vercel-ip-country-region": "CA", "sec-gpc": "1" });
  await v.context.addInitScript(() => Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true, configurable: true }));
  const page = v.page;
  await page.goto("/");
  await expect.poll(async () => (await state(page)).collected.length, { timeout: 5000 }).toBeGreaterThan(0);

  const api = await page.evaluate(() => { const p = (window as unknown as { Shopify: { customerPrivacy: Record<string, () => unknown> } }).Shopify.customerPrivacy; return { sale: p.saleOfDataAllowed!(), analytics: p.analyticsProcessingAllowed!() }; });
  expect(api).toEqual({ sale: false, analytics: true });
  const { collected } = await state(page);
  expect(collected[0]!.body.consent).toMatchObject({ analytics: true, sale_of_data: false });
  const archway = collected[0]!.body.events[0]!.context.archway as { consent?: Record<string, unknown> } | undefined;
  expect(archway?.consent).toMatchObject({ sale_of_data: "denied", ad_user_data: "denied", consent_scope: "analytics", gpc: true });
  const calls = await consentCalls(page);
  expect(calls.every((c) => (c[2] as Record<string, string>).ad_user_data === "denied")).toBe(true);
  await v.close();
});

test("a Shopify-style custom pixel written against analytics.subscribe hears nothing before consent and receives events after Accept all", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  const page = v.page;
  await page.goto("/");
  const checkout = { checkout: { token: "t", currencyCode: "USD", subtotalPrice: { amount: 10, currencyCode: "USD" }, totalPrice: { amount: 12, currencyCode: "USD" }, totalTax: { amount: 2, currencyCode: "USD" }, shippingLine: null, lineItems: [], discountApplications: [], discountsAmount: null, attributes: [], email: null, phone: null, order: null, shippingAddress: null, billingAddress: null, transactions: [], delivery: { selectedDeliveryOptions: [] }, localization: { country: { isoCode: "US" }, language: { isoCode: "EN" }, market: { id: "1", handle: "us" } }, buyerAcceptsEmailMarketing: false, buyerAcceptsSmsMarketing: false, smsMarketingPhone: null } };
  type Host = { ArchwayPixelShopify: { runCustomPixel(src: string, o: Record<string, unknown>): unknown; publish(n: string, d: unknown): void } };
  await page.evaluate((data) => {
    const host = (window as unknown as Host).ArchwayPixelShopify;
    (window as unknown as { __seen: string[] }).__seen = [];
    // Written exactly as in Shopify's custom-pixel editor: the code uses the globals `analytics`, `init`, `browser` and `settings`.
    host.runCustomPixel(`analytics.subscribe("checkout_started", (e) => window.__seen.push(e.name + ":" + e.data.checkout.currencyCode));`, { settings: {}, permissions: { analytics: true, marketing: false, preferences: false, saleOfData: "disabled" } });
    host.publish("checkout_started", data);
  }, checkout);
  const seen = () => page.evaluate(() => (window as unknown as { __seen: string[] }).__seen);
  expect(await seen()).toEqual([]); // opt-in region, no answer yet

  await page.getByRole("dialog").getByRole("button", { name: "Accept all" }).click();
  await page.evaluate((data) => (window as unknown as Host).ArchwayPixelShopify.publish("checkout_started", data), checkout);
  expect(await seen()).toEqual(["checkout_started:USD"]);

  // The page-level `all_events` subscriber from the fixture saw page_viewed and checkout_started too, each with a client id.
  const all = await page.evaluate(() => (window as unknown as { __received: { name: string; hasClientId: boolean }[] }).__received);
  expect(all.map((e) => e.name)).toEqual(expect.arrayContaining(["page_viewed", "checkout_started"]));
  expect(all.every((e) => e.hasClientId)).toBe(true);
  await v.close();
});

test("the banner is keyboard operable: focus is trapped in the dialog and Tab stays inside", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "GB" });
  const page = v.page;
  await page.goto("/");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]"))).toBe(true);
  }
  await v.close();
});
