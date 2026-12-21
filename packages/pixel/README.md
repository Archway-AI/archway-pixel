# @archwayai/pixel

Browser analytics for Shopify-compatible shops. The core is vendor neutral: one event spec (`archway.event.v1`), first-party identity, click ids, consent gating and a batching first-party transport. On top of it sits a Shopify layer, so the Shopify custom pixels, GTM tutorial pixels and Hydrogen storefronts you already have run unchanged.

The package makes no request to a `shopify.com` or `shopifysvc.com` host. Events go to your own collector only.

Apache-2.0. ESM only. React and `@shopify/hydrogen` are optional peers.

| Entry | What it is |
|---|---|
| `@archwayai/pixel` | The core: `init`, `createPixel`, consent sources, money helpers. |
| `@archwayai/pixel/shopify` | Shopify's `analytics.subscribe` and `publish`, the translation tables, the engine encoder, a custom-pixel host. |
| `@archwayai/pixel/hydrogen` | `archwayDestination` and `installAnalyticsBus` for Hydrogen 2026-10. |
| `@archwayai/pixel/react` | `ArchwayPixelProvider`, hooks and `ArchwayHydrogenBridge`. |
| `@archwayai/pixel/ga4` | Core events to GA4 names, pushed to `dataLayer`, plus opt-in 2-way GTM `dataLayer` ingestion. |
| `@archwayai/pixel/plugins` | Opt-in plugin bus with 4 event-processing phases (`before`, `enrichment`, `destination`, `after`) plus lifecycle-only `utility` plugins (`load`/`unload`), consent-aware gating, and async-safe teardown. |
| `@archwayai/pixel/in-app` | Opt-in in-app message and notification inbox runtime. |
| `@archwayai/pixel/iife`, `/iife-shopify` | The plain `<script>` builds. |

The name and field tables are in `docs/mapping.md`.

## Install

```sh
pnpm add @archwayai/pixel
```

## A plain site: script tag

```html
<script src="/archway-pixel-shopify.global.js"
        data-collector="/api/collect" data-token="PUBLIC_WRITE_KEY" defer></script>
```

The tag starts the pixel. Then use the globals:

```js
ArchwayPixelShopify.track("lead_submitted", { lead_type: "demo" });
ArchwayPixelShopify.custom("my_app:thing", { a: 1 });   // an event of your own
ArchwayPixelShopify.analytics.subscribe("page_viewed", (event) => { /* a Shopify envelope */ });
```

`archway-pixel.global.js` is the core alone (`ArchwayPixel.init`, `getPixel`) and is smaller.

## A plain site: ESM

```ts
import { init } from "@archwayai/pixel";

const pixel = init({ collector: "/api/collect", token: "PUBLIC_WRITE_KEY" });
pixel.page();
pixel.track("product_viewed", {
  currency: "USD",
  product: { product_id: "p1", name: "Hat", price_minor: 1999 },
});
```

Money is an integer in minor units plus a `currency` (`price_minor: 1999` is 19.99 USD). `toMinor` and `toDecimal` convert.

`track` takes only the spec's event names. An event of your own goes through `pixel.custom("my_event", { ... })`. The browser drops an invalid event alone (an unknown `track` name, a `*_minor` that is not a non-negative integer, a `currency` that is not an ISO 4217 code) and warns in the console unless `environment` is `"production"` (or you pass `debug: true`). The rest of the batch is sent.

## The Shopify layer

```ts
import { initShopify } from "@archwayai/pixel/shopify";

const { pixel, analytics } = initShopify({ collector: "/api/collect", token: "PUBLIC_WRITE_KEY" });

analytics.subscribe("all_events", (event) => {
  // event: { id, name, timestamp, clientId, seq, type, context, data }
});
analytics.publish("page_viewed", {});            // becomes a core page event
analytics.publish("my_app:thing", { a: 1 });     // a custom event
```

- `subscribe` takes a Shopify event name, `all_events`, `all_standard_events` or `all_custom_events`. It returns `Promise<undefined>`, as Shopify's does.
- A published event reaches each subscriber once, as you gave it. The core copy is not echoed back.
- Core events with a Shopify name (`product_added` is `product_added_to_cart`) reach subscribers as that Shopify event. Core events with none reach `all_events` as custom events.
- Personal data in a checkout (email, phone, names, addresses) is never copied into the core event. It stays in the payload for page subscribers only.
- By default the pixel publishes standard events too, which Shopify's own `publish` does not allow. Pass `publishStandard: false` to refuse them.

### Where the events go

`encode: "engine"` (the default) sends the body the current Archway engine collector accepts: Shopify event names and shapes, with the core data it has no column for under `context.archway`. Events the engine cannot take (custom events, identify, alias, group) are not sent in this mode. `encode: "archway"` sends the full core batch. `docs/collector-gaps.md` lists what the engine does not yet take.

### Running an existing custom pixel

```ts
import { runCustomPixel } from "@archwayai/pixel/shopify";

runCustomPixel(`
  analytics.subscribe("checkout_completed", (event) => {
    gtag("event", "purchase", { transaction_id: event.data.checkout.order.id });
  });
`, { analytics, permissions: { analytics: true, marketing: true } });
```

A custom pixel is code written against the globals `analytics`, `init`, `browser` and `settings`. The host starts it only while the visitor allows every purpose it declares (analytics, marketing, preferences, sale of data), and it hears events only then. A pixel that declares no purpose always runs.

**This is not a sandbox.** Shopify runs a custom pixel in a sandboxed iframe. Here the code runs on your page, with the page's access: it can read the DOM and every cookie. Run only code you trust. A source string also needs `unsafe-eval` in your Content-Security-Policy; pass a function to avoid that. A sandboxed host is a later step.

## Hydrogen 2026-10

Hydrogen publishes its events on `window.Shopify.analytics`. One destination maps them into the core spec:

```ts
import { archwayDestination } from "@archwayai/pixel/hydrogen";

window.Shopify?.analytics?.addDestination(
  archwayDestination({ collector: "/api/collect", token: "PUBLIC_WRITE_KEY" }),
);
```

Pass a config, and the destination starts and stops its own pixel (starting one replaces any pixel `init` made before, so with the React provider pass the pixel, or use the bridge). Pass a pixel you made, and it uses that one. Setting it up twice is safe, and its cleanup unsubscribes.

It reads the real 2026-10 payloads: money strings become minor units, `products[]` becomes one `product_viewed` each, a cart line event becomes `product_added` or `product_removed` with the quantity change (current line minus previous line), `collection_viewed` is a product list, `search_viewed` is `search_submitted`, and `cart_updated` is a custom event.

### A storefront with no `ShopifyScripts`

`useCartAnalytics()` and `trackCartAnalytics()` throw when `window.Shopify.analytics` is missing. If you do not render `ShopifyScripts`, install a stand-in first:

```ts
import { installAnalyticsBus } from "@archwayai/pixel/hydrogen";

const { bus } = installAnalyticsBus({ shop: { channel: "headless", shopId: "123456" }, pixel });
```

It adds `window.Shopify.analytics` (`publish`, `addDestination`, `getConfig`) only when none exists. It loads no script and makes no request. It keeps the last 500 events for destinations added later, fills the page URL on view events and the shop when absent, and passes events on only while the visitor allows analytics. When the visitor answers no, it clears its buffer. Install it before anything reads the bus.

Note: `ShopifyScripts` renders Shopify's own bus script even with `shopifyAnalytics={false}`. Where it renders, a bus already exists and `installAnalyticsBus` does nothing. If you install yours on a page that also renders `ShopifyScripts`, install it first: Shopify's script throws when a bus is already there.

### A Next.js storefront on Vercel

```tsx
// components/archway.tsx
"use client";
import { ArchwayHydrogenBridge, ArchwayPixelProvider } from "@archwayai/pixel/react";
import type { ReactNode } from "react";

const config = { collector: "/api/collect", token: process.env.NEXT_PUBLIC_ARCHWAY_TOKEN };

export function Archway({ children }: { children: ReactNode }) {
  return (
    <ArchwayPixelProvider config={config} bus>
      <ArchwayHydrogenBridge />
      {children}
    </ArchwayPixelProvider>
  );
}
```

Wrap the layout's children in `<Archway>`. Keep `config` a module constant: a new object each render restarts the pixel. `bus` installs the bus when `ShopifyScripts` is not rendered; with `ShopifyScripts` on the page, drop it.

A store that already has a helper such as `addAnalyticsDestination(destination)` (a thin wrapper over `window.Shopify.analytics.addDestination`) can add the destination in one line:

```ts
addAnalyticsDestination(archwayDestination(config));
```

`addAnalyticsDestination` is the store's own helper, not a Hydrogen export.

The React entry, in short: `ArchwayPixelProvider` starts the pixel while it renders (so a child's effect finds the bus) and stops it on unmount. `useArchwayPixel()` and `useShopifyAnalytics()` return the pixel and the `analytics` object, or `undefined` on the server. Works with React 18 and 19. Under Strict Mode the pixel and the bus stay up across the mount, unmount and remount: the provider stops them one task after the last unmount.

## Touches

Each visit, and each new campaign, ad or click URL inside a visit, is one touch. Events carry the current one: `context.campaign` (UTM fields and `utm_id`, `ad_id`, `adset_id`, `campaign_id`, `placement`) is whole and never mixes two ads, and `context.touch` is `{ id, at, landing_path, referrer_origin }`. `pixel.touches` is the newest 10 touches, newest first, kept (28 days, in insertion order) in one stored record with the session while analytics is allowed (their click ids only while marketing is). `context.click_ids` stays one set for the whole session; a newer value for a key replaces the older one. A URL with a click id is an existing touch when any touch of the session has the same campaign and click ids; a URL with a campaign and no click id, when any touch has the same campaign. One limit: the same ad with no click id, clicked again after another ad in one session, is not a new touch. The rules are in `docs/event-spec.md`.

## GA4

```ts
import { ga4DataLayer } from "@archwayai/pixel/ga4";
ga4DataLayer(pixel);
```

Every core event with a GA4 name is pushed to `dataLayer` the way Google's GTM guide does (`{ ecommerce: null }` first, then the event). `toGa4(event)` returns the name and parameters without pushing. The tables are in `docs/mapping.md`.

## Consent

Nothing leaves the browser until the visitor's answer is known. While it is unknown, events wait in memory (never in storage). A "no" to analytics empties the queue. A "yes" sends it. Marketing data (click ids) is in an event only when marketing was allowed when the event happened. The campaign, the ad ids and the touch are analytics data: they are in an event only while analytics is allowed.

Subscribers follow the same rule, as Shopify's web pixels do. `pixel.subscribe`, `analytics.subscribe` and `ga4DataLayer` hear nothing while the answer is unknown. After a "yes" to analytics they get the events held until then, in order, and then each event as it happens. After a "no" they hear nothing. So the `analytics.subscribe` example above is safe by default. Code that sends nothing off the page can opt out of the wait with `{ consentExempt: true }` as the third argument. The reasoning is in `docs/compat.md` section 10.

Withdrawal is complete. When the visitor withdraws analytics, the pixel removes the stored session and touches, `_archway_cid`, `_fbc` and `_fbp`, whichever page wrote them. When the visitor withdraws only marketing, it removes `_fbc` and `_fbp`, and the click ids from the session and the stored touches. The one exception is an `_archway_cid` that the server marks as its own with an `_archway_cid_server=1` cookie (`docs/collector-gaps.md`).

Private addresses. On account, order, checkout and cart pages the address holds a private code (`/account/reset/<id>/<token>`, `/orders/<token>`, `/checkouts/<token>`, `/cart/c/<token>`). Everything the pixel sends, and every event `pixel.subscribe` hears, `context.page_path` and `touch.landing_path` alike, keeps only the first segment after an optional locale and shop number (`/account`, `/orders`), and `page_title` is left out. These pages count as page views but group together in a report. `@archwayai/pixel/in-app` still matches `urlGlob` on the real path, on the page. The Shopify-shaped `analytics` subscribers and custom pixels keep the `context.document.location` Shopify defines, which is the real address; it stays on the page unless your own pixel code sends it.

By default the pixel reads `window.Shopify.customerPrivacy` (the Customer Privacy API), which `@archwayai/cmp` implements and which Shopify's own banner implements too. Both work. Global Privacy Control caps marketing and data sale for every source, including `staticConsent` and `manualConsent`. You can pass your own source: `staticConsent(true)`, `manualConsent()` and `shopifyConsent()` are exported from the core.

## Size

Measured on 2026-12-17, gzip level 9:

| Bundle | Size | CI budget |
|---|---|---|
| Core, script build (`archway-pixel.global.js`) | 7012 B (6.8 KB) | 7232 B |
| Core, ESM `import { init }` | 6935 B (6.8 KB) | 7168 B |
| Core plus the Shopify layer, script build | 12053 B (11.8 KB) | 12096 B |
| Shopify layer, ESM `import { initShopify }` | 11064 B (10.8 KB) | 11072 B |

`pnpm size` reports every row and fails the build over its budget, and CI runs it. A budget is the measured size plus about 3%. The core was 4032 B (script) and 3939 B (ESM) before the review fixes, which added the closed event list, the ISO 4217 code list and the consent-aware subscribers. The first commit's message said 3.9 KB; that was the ESM figure at the time, not the script build.

## Develop

```sh
pnpm --filter @archwayai/pixel typecheck
pnpm --filter @archwayai/pixel test
pnpm --filter @archwayai/pixel build
pnpm --filter @archwayai/pixel size
```
