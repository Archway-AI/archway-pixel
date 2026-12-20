# @archwayai/cmp

Archway's consent management platform for storefronts. It shows an accessible consent banner and publishes the visitor's choice to the signals that tags already read:

- `window.Shopify.customerPrivacy` (Shopify's Customer Privacy API surface), with the `visitorConsentCollected` document event;
- Google Consent Mode v2 (`gtag('consent', 'default' | 'update', …)`);
- a first-party `_archway_consent` cookie;
- an optional consent record sent to your own endpoint ([contract](../../docs/consent-record.md)).

The Archway pixel (`@archwayai/pixel`) reads the CMP through `window.Shopify.customerPrivacy` and the `archway:consent` event, exactly as it reads any other CMP. Every name used for Shopify and Google is checked in [docs/compat.md](../../docs/compat.md).

## Install

```sh
pnpm add @archwayai/cmp
```

The package ships:

| Entry | What it is |
| --- | --- |
| `@archwayai/cmp` | `init`, `createCmp`, `consentScope`, `regionFromHeaders`, the banner, and the mappings. |
| `@archwayai/cmp/react` | `<ConsentBanner/>` and `useConsent()`. |
| `@archwayai/cmp/regions` | The region rules table, `regionFromHeaders`, and built-in regional policies. |
| `@archwayai/cmp/adapters` | Pure `googleConsent()` and `shopifyConsent()` mapping helpers. |
| `@archwayai/cmp/tcf` | IAB TCF v2.4 readiness and `tcfInstaller()`. Node or bundler only. |
| `dist/archway-cmp.global.js` | A script for a plain `<script>` tag. It defines `window.ArchwayCMP`. |
| `dist/archway-cmp.css` | The default banner stylesheet. |

## Plain sites and Shopify themes

Serve both files from your own origin. Put the script **before** any Google tag, so that the Consent Mode default comes first. The script never loads a third-party script and never calls a Shopify or Google host.

```html
<link rel="stylesheet" href="/assets/archway-cmp.css">
<meta name="archway-region" content="DE"><!-- or set window.__ARCHWAY_REGION__, or pass config.region -->
<script src="/assets/archway-cmp.global.js"
        data-policy-revision="2026-12"
        data-shop="example.myshopify.com"
        data-privacy-policy-url="/policies/privacy-policy"></script>
```

The script starts by itself when its tag has `data-policy-revision`, `data-shop` or `data-config`. Other attributes: `data-tenant`, `data-customer-id`, `data-region`, `data-record-endpoint`, `data-shopify-forward="true"`, `data-shopify-mode="replace"`, `data-banner="false"`, `data-privacy-policy-label`, `data-auto-init="false"`, and `data-config` (JSON with any `init()` option). To start it yourself:

```js
ArchwayCMP.init({
  policyRevision: '2026-12',           // change it to ask everyone again (an earlier refusal stays a refusal)
  shop: 'example.myshopify.com',
  region: { country: 'US', province: 'CA' },
  banner: {
    text: { title: 'Your privacy', description: '…' },   // from shop settings
    links: [{ label: 'Privacy policy', href: '/policies/privacy-policy' }],
  },
})
```

Add a footer link that calls `ArchwayCMP.getCmp().showPreferences()` if you hide the built-in reopen control with `banner.reopen: false`.

### Region

The region must come from a value your server provides. The CMP never asks a third party. Read it on your server with `regionFromHeaders(request.headers)` (Vercel `x-vercel-ip-country` and `x-vercel-ip-country-region`, or Cloudflare `cf-ipcountry`), and write it into the page as `config.region`, `window.__ARCHWAY_REGION__` or `<meta name="archway-region" content="US-CA">`. Trust these headers only when your ingress replaces them.

| Rule | Regions | Before a choice |
| --- | --- | --- |
| opt-in | EEA, UK, Switzerland, Canada, Québec, Mexico, and any unknown region | Everything optional is off. The banner opens. |
| opt-out | US states and territories | Everything is on, minus GPC. A "Your privacy choices" control reopens the choices. |

Override per shop with `regionOverrides: { 'US-NY': 'opt-in', AU: { model: 'opt-out' } }`. Shopify does not publish its list of US opt-out states, so set the list your policy needs.

### What the CMP publishes

- **`window.Shopify.customerPrivacy`**: `analyticsProcessingAllowed()`, `marketingAllowed()`, `preferencesProcessingAllowed()`, `saleOfDataAllowed()`, `currentVisitorConsent()`, `shouldShowBanner()`, `saleOfDataRegion()`, `getRegion()` (Shopify's format, for example `"USCA"`), and `setTrackingConsent(consent, callback?)`, which also returns a promise. A category left out of `setTrackingConsent` keeps its value and stays unset: `currentVisitorConsent()` reports `''` for it, and `{ sale_of_data: false }` in California leaves analytics as it was (shopify.dev, `docs/compat.md` section 4). In an opt-in region a choice that leaves analytics unset is not yet an answer, so the banner still shows. It adds `archwayCmp: true`, `archwayRegion` (`"US-CA"`) and `policyRevision`. If Shopify's own script defined the object first, or defines it later, the CMP wraps it: Archway's methods answer, and Shopify's other methods stay reachable. Its `firstPartyMarketingAllowed()` and `thirdPartyMarketingAllowed()` answer from the CMP's choice, but Shopify's other readers (`getTrackingConsent`, `getCCPAConsent`, `consentId`) still fall through to Shopify's live state, and a script that replaces `window.Shopify` or redefines the property with `Object.defineProperty` bypasses the CMP. Set `shopify.mode: 'replace'` to drop Shopify's object. If `Shopify.loadFeatures` is missing, the CMP adds one that answers `consent-tracking-api`.
- **Forwarding to Shopify** (off by default): with `shopify.forward: true` and Shopify's script on the page, each saved choice is also sent to Shopify's own `setTrackingConsent` (only the categories the call specified, via `shopifyConsent()`), with `shopify.headless` keys for headless stores. The CMP checks the callback and Shopify's resulting state, and reports a mismatch through `onError`.
- **Events** on `document`, after the state changes: `visitorConsentCollected` (detail `{ analyticsAllowed, marketingAllowed, preferencesAllowed, saleOfDataAllowed, … }`) when the visitor saves or withdraws a choice (as Shopify's does: not on every page load), and `archway:consent` (the full state, including `consentScope`) for every change and at start.
- **Google Consent Mode v2**: `default` at start (denied where opt-in applies, granted where opt-out applies, minus GPC, with `wait_for_update`), then `update` for a stored choice (or an older revision's refusal that differs from the defaults) and on every change. It creates `window.dataLayer` and `gtag` if they are missing. `google: false` turns it off.
- **GPC**: `navigator.globalPrivacyControl === true`, or an objection seen in the last 180 days, turns sale of data off and caps marketing at analytics.
- **Cookie** `_archway_consent`: the policy revision, categories, region, rule and time. SameSite=Lax, Secure on https, 180 days. A new `policyRevision` invalidates the grants in it: nobody keeps a "yes" given under an older revision. A refusal made under an older revision still counts as a refusal, so a tab that has not reloaded, or a page that loads under the new revision, never falls back to the region's all-granted defaults over it. A partial save under the new revision keeps those refusals, the reopened banner shows them off, and Global Privacy Control refreshing the cookie does not erase them. Only an explicit yes (Accept all, or that category switched on) lifts one.
- **Several tabs.** Every read of the state, and every save, first reads the cookie again. An answer or a Global Privacy Control objection another tab saved is taken at once, and is told once to listeners, `archway:consent`, `onChange` and Google Consent Mode, as a local change is. It is not recorded again: the tab that saved it did. A partial save keeps the stored objection and its time.
- **Consent record**: set `recordConsent: 'https://…'` to POST each decision ([body](../../docs/consent-record.md)).
- **`consentScope(snapshot)`** gives `marketing`, `analytics`, `unknown` or `denied`, using the rule in docs/event-spec.md.
- **`__tcfapi` and `__gpp`** stay off. `publish: { tcf: true }` with `tcf.install` (for example `tcfInstaller(receiptService)` from `@archwayai/cmp/tcf`) installs the TCF API only in a build that carries an IAB enrollment. `publish.gpp` requires a host-provided installer.

Every call into the page is guarded. An error goes to `onError(error, where)` and never stops the page or a pixel event.

### Theme

The banner uses only CSS variables: `--archway-cmp-surface`, `--archway-cmp-text`, `--archway-cmp-accent`, `--archway-cmp-on-accent`, `--archway-cmp-radius` and `--archway-cmp-font`.

```css
.archway-cmp { --archway-cmp-accent: #5b3468; --archway-cmp-radius: 4px; --archway-cmp-font: Georgia, serif; }
```

## Hydrogen

Serve the CMP from your own origin: copy `node_modules/@archwayai/cmp/dist/archway-cmp.global.js` and `archway-cmp.css` into `public/`, or start it from the ESM entry in a client effect. Turn on `shopify.forward` so that each choice also reaches Shopify, which checkout needs.

```tsx
// app/components/ArchwayConsent.tsx, rendered once from app/root.tsx
import { useState } from 'react'
import { init } from '@archwayai/cmp'
import { ConsentBanner } from '@archwayai/cmp/react'

export function ArchwayConsent({ region, text, headless }) {
  // init() runs once in the browser; on the server there is no window and nothing starts.
  const [cmp] = useState(() => (typeof window === 'undefined' ? null : init({
    policyRevision: '2026-12',
    region,                                    // from regionFromHeaders(request.headers) in the root loader
    banner: false,                             // <ConsentBanner/> renders it instead
    shopify: { forward: true, headless },      // { headlessStorefront: true, checkoutRootDomain, storefrontRootDomain, storefrontAccessToken }
  })))
  return <ConsentBanner cmp={cmp} text={text} links={[{ label: 'Privacy policy', href: '/policies/privacy-policy' }]} />
}
```

**Hydrogen 2026-10, with no script from Shopify (recommended).** Do not render `ShopifyScripts`. The CMP installs `window.Shopify.customerPrivacy` itself, so nothing contacts a Shopify host. Start it with `shopify: { mode: 'replace' }` (as in the component above, without `forward`), and install the pixel's bus stand-in so Hydrogen's `useCartAnalytics()` finds `window.Shopify.analytics`: see [`@archwayai/pixel` "A storefront with no `ShopifyScripts`"](../pixel/README.md). The pixel then reads this CMP's answer, and holds events until the visitor allows analytics.

Limits of that setup:

- `ShopifyScripts` renders Shopify's own bus script even with `shopifyAnalytics={false}`. A page that renders it loads Shopify's script, so leave it out entirely.
- Shopify's bus script throws when the Archway bus is already on the page. Never render both.
- In the vercel/shop storefront, the cart and page trackers mount inside `ShopifyScriptsTracker`. With Shopify scripts off they do not mount, so the storefront must mount them itself.

**Hydrogen 2026-10, with `ShopifyScripts` (Shopify's script stays on the page).** `ShopifyScripts` loads Shopify's Customer Privacy API in every consent mode. Use `consent={{ mode: 'custom-banner', setup: async () => {} }}` and render `<ArchwayConsent/>`. The CMP wraps Shopify's object when it arrives. Hydrogen sends events to destinations only while `analyticsProcessingAllowed()` is true, and with the CMP in front that answer is the visitor's choice. The docs do not say whether the bus re-reads the object for every event; check it on your store.

**Hydrogen 2026-04 and earlier (legacy).** Keep `useCustomerPrivacy` / `Analytics.Provider` for Shopify's own script, and start the CMP before it. `getCustomerPrivacy()` then returns the CMP's object, and Hydrogen's own `setTrackingConsent` wrapper adds the headless keys. Give `Analytics.Provider` an explicit `canTrack`:

```tsx
<Analytics.Provider cart={cart} shop={shop} consent={consent}
  canTrack={() => window.Shopify?.customerPrivacy?.analyticsProcessingAllowed() ?? false}>
```

`useCustomerPrivacy` has no documented option to load a different script URL, so the CMP does not replace Shopify's script there; it wraps it.

## React

```tsx
import { ConsentBanner, useConsent } from '@archwayai/cmp/react'

function PrivacyLink() {
  const consent = useConsent()
  return <span>{consent?.state.consentScope}</span>
}
```

`<ConsentBanner cmp={…}/>` and `useConsent(cmp?)` use the instance that `init()` created when `cmp` is not given. For a banner of your own, use `createBannerController(cmp, messages)`: views `closed`, `first-layer` and `preferences`, and actions `acceptAll`, `rejectAll`, `save`, `withdraw` and `reopen`.

## Architecture Modules

Key sub-modules under `src/`:

| Path | What it does |
| --- | --- |
| `src/regions.mjs` | Regional notices from coarse, trusted geolocation: EEA, UK, Canada, Québec, Mexico and US states. The CMP's rules table builds on it. |
| `src/decisions.mjs` | Destination permissions from a TCF-style choice, with a GPC objection blocking sale or sharing. |
| `src/adapters.mjs` | `googleConsent()` and `shopifyConsent()`. Consent Mode and the Shopify forward use them. |
| `src/tcf/` | IAB TCF v2.4 readiness: the private preview model, publisher restrictions, the loading interface, the frame bridge, the enrolled validation installation and the receipt host. See [receipt integration](src/tcf/receipt-integration.md). |
| `src/ledger/`, `src/tcf/receipt-*`, `src/notice-head.mjs` | The first-party receipt ledger (SQLite reference, Node only), pending-choice storage and the 180-day GPC objection. |
| `src/ui/` | The TCF notice renderer (`mountConsent`), choices, appearance and its stylesheet. The new banner reuses its reviewed English labels. |
| `src/conformance/` | The vendor-snapshot verifier and the [web control workbook](src/conformance/web-controls.md). |
| `src/publisher.mjs` | `preparePublisher`, which builds the notice and TCF model from the same approved files. |

## Develop

```sh
pnpm --filter @archwayai/cmp test        # node --test and vitest (jsdom)
pnpm --filter @archwayai/cmp typecheck
pnpm --filter @archwayai/cmp build
pnpm --filter @archwayai/cmp size        # the script build must stay under its gzip budget
```

Size, measured on 2026-12-06 (gzip level 9): the script build `archway-cmp.global.js` is 11117 B (10.9 KB) and CI holds it to 11456 B.

Licence: Apache-2.0.
