// Review H1 and H2 in a real browser, against the built bundles: withdrawal removes every identifier the pixel wrote on an earlier page, and no subscriber hears an event
// before the visitor answers or after Reject all (unless it registered as consent-exempt).
import { expect, test } from "@playwright/test";
import type { Browser, Page } from "@playwright/test";

type Collected = { body: { events: { name: string }[] } };
const state = async (page: Page) => (await (await page.request.get("/__state")).json()) as { collected: Collected[] };
const received = (page: Page) => page.evaluate(() => (window as unknown as { __received: { name: string }[] }).__received.map((e) => e.name));
type Host = { ArchwayPixelShopify: { analytics: { subscribe(n: string, cb: (e: { name: string }) => void, o?: { consentExempt?: boolean }): void; publish(n: string, d: unknown): void } } };

test.beforeEach(async ({ request }) => { await request.get("/__reset"); });

async function visitor(browser: Browser, headers: Record<string, string>) {
  const context = await browser.newContext({ extraHTTPHeaders: headers });
  return { context, page: await context.newPage() };
}
const cookieNames = async (context: { cookies(): Promise<{ name: string }[]> }) => (await context.cookies()).map((c) => c.name).sort();
const IDENTIFIERS = ["_archway_cid", "_fbc", "_fbp"];

test("H1: accept on page 1, withdraw on page 2: _archway_cid, _fbc, _fbp and the stored session are all gone", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  await v.page.goto("/?fbclid=CLICKH1&gclid=GH1");
  await v.page.getByRole("dialog").getByRole("button", { name: "Accept all" }).click();
  await expect.poll(async () => (await state(v.page)).collected.length, { timeout: 5000 }).toBeGreaterThan(0);
  expect(await cookieNames(v.context)).toEqual(expect.arrayContaining(IDENTIFIERS));

  // Page 2 is a new page load: the pixel there did not write these cookies in its own lifetime.
  await v.page.goto("/?page=2");
  await v.page.waitForFunction(() => !!(window as unknown as { ArchwayCMP?: { getCmp?(): unknown } }).ArchwayCMP?.getCmp?.());
  await expect(v.page.getByRole("dialog")).toHaveCount(0); // the stored choice stands: no banner
  expect(await cookieNames(v.context)).toEqual(expect.arrayContaining(IDENTIFIERS));
  await v.page.evaluate(() => (window as unknown as { ArchwayCMP: { getCmp(): { withdraw(): void } } }).ArchwayCMP.getCmp().withdraw());
  await expect.poll(async () => (await cookieNames(v.context)).filter((n) => IDENTIFIERS.includes(n)), { timeout: 3000 }).toEqual([]);
  expect(await v.page.evaluate(() => Object.keys(localStorage))).not.toContain("archway_session");
  await v.context.close();
});

test("H1: withdrawing only marketing on page 2 removes _fbc and _fbp and keeps _archway_cid", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  await v.page.goto("/?fbclid=CLICKH1b");
  await v.page.getByRole("dialog").getByRole("button", { name: "Accept all" }).click();
  await expect.poll(async () => (await state(v.page)).collected.length, { timeout: 5000 }).toBeGreaterThan(0);
  await v.page.goto("/?page=2");
  await v.page.waitForFunction(() => !!(window as unknown as { ArchwayCMP?: { getCmp?(): unknown } }).ArchwayCMP?.getCmp?.());
  await v.page.evaluate(() => (window as unknown as { ArchwayCMP: { getCmp(): { save(c: object): void } } }).ArchwayCMP.getCmp().save({ marketing: false }));
  await expect.poll(async () => (await cookieNames(v.context)).filter((n) => n === "_fbc" || n === "_fbp"), { timeout: 3000 }).toEqual([]);
  expect(await cookieNames(v.context)).toContain("_archway_cid");
  await v.context.close();
});

test("H2: a subscriber written like the README's example hears nothing before the answer, then the held events after Accept all", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  await v.page.goto("/");
  await expect(v.page.getByRole("dialog")).toBeVisible();
  await v.page.evaluate(() => (window as unknown as Host).ArchwayPixelShopify.analytics.publish("page_viewed", {}));
  expect(await received(v.page)).toEqual([]); // the fixture's own subscriber, and two page views, before any answer
  await v.page.getByRole("dialog").getByRole("button", { name: "Accept all" }).click();
  await expect.poll(() => received(v.page), { timeout: 3000 }).toEqual(["page_viewed", "page_viewed"]);
  await v.context.close();
});

test("H2: after Reject all no subscriber hears an event, held or new", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "FR" });
  await v.page.goto("/");
  await v.page.getByRole("dialog").getByRole("button", { name: "Reject all" }).click();
  await v.page.evaluate(() => (window as unknown as Host).ArchwayPixelShopify.analytics.publish("page_viewed", {}));
  await v.page.waitForTimeout(500);
  expect(await received(v.page)).toEqual([]);
  expect((await state(v.page)).collected).toHaveLength(0);
  await v.context.close();
});

test("H2: a subscriber registered as consent-exempt hears events at once, while a gated one waits", async ({ browser }) => {
  const v = await visitor(browser, { "x-vercel-ip-country": "DE" });
  await v.page.goto("/");
  await v.page.evaluate(() => {
    const w = window as unknown as Host & { __exempt: string[] };
    w.__exempt = [];
    w.ArchwayPixelShopify.analytics.subscribe("all_events", (e) => w.__exempt.push(e.name), { consentExempt: true });
    w.ArchwayPixelShopify.analytics.publish("page_viewed", {});
  });
  expect(await v.page.evaluate(() => (window as unknown as { __exempt: string[] }).__exempt)).toEqual(["page_viewed"]);
  expect(await received(v.page)).toEqual([]);
  await v.context.close();
});
