# Archway Pixel (`archway-pixel`)

[![CI](https://github.com/Archway-AI/archway-pixel/actions/workflows/ci.yml/badge.svg)](https://github.com/Archway-AI/archway-pixel/actions/workflows/ci.yml)
[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](LICENSE)
[![@archwayai/pixel 3.1.1](https://img.shields.io/badge/%40archwayai%2Fpixel-3.1.1-0f766e.svg)](https://www.npmjs.com/package/@archwayai/pixel)
[![@archwayai/cmp 1.0.0](https://img.shields.io/badge/%40archwayai%2Fcmp-1.0.0-0f766e.svg)](https://www.npmjs.com/package/@archwayai/cmp)

First-party browser analytics and consent management for Shopify-compatible storefronts, including Hydrogen shops that load no script from Shopify. Both runtime packages make zero requests to third-party hosts and hold every bundle under a CI-enforced gzip budget.

```mermaid
flowchart LR
  STORE["Storefront (Shopify, Hydrogen, React, or Web)"] --> CMP["@archwayai/cmp (Consent Gate: Customer Privacy API, GCM v2, GPC)"]
  CMP -->|"Consent state and signals"| PIXEL["@archwayai/pixel (Event Queue and archway.event.v1 Core)"]
  PIXEL -->|"Batched first-party POST"| COLLECTOR["First-Party Endpoint (/api/collect)"]
```

## Install

```sh
pnpm add @archwayai/pixel @archwayai/cmp
```

## Quickstart

Start `@archwayai/cmp` before `@archwayai/pixel` so consent defaults and `window.Shopify.customerPrivacy` are active before the first event fires. Events stay in memory while consent is unknown, flush when analytics is allowed, and discard immediately on denial or withdrawal.

```ts
import { init as initCmp } from "@archwayai/cmp";
import { init as initPixel, toMinor } from "@archwayai/pixel";

initCmp({
  policyRevision: "2026-12",
  shop: "example.myshopify.com",
  region: { country: "US", province: "CA" },
  banner: {
    links: [{ label: "Privacy policy", href: "/policies/privacy-policy" }],
  },
});

const pixel = initPixel({
  collector: "/api/collect",
  token: "PUBLIC_WRITE_KEY",
});

pixel.page();
pixel.track("product_viewed", {
  currency: "USD",
  product: {
    product_id: "sku-101",
    name: "Canvas Tote",
    price_minor: toMinor(29.95, "USD"),
  },
});
```

Include `@archwayai/cmp/archway-cmp.css` for the default banner styles, or pass `banner: false` to render your own UI with `@archwayai/cmp/react` or `createBannerController`. For Shopify custom pixels and Hydrogen storefronts, see [`@archwayai/pixel`](packages/pixel/README.md) and [`@archwayai/cmp`](packages/cmp/README.md).

## Packages

| Package | Version | Status | What it does |
| --- | --- | --- | --- |
| [`@archwayai/pixel`](packages/pixel/README.md) | `3.1.1` | Published on npm | Vendor-neutral event core (`archway.event.v1`), Shopify compatibility layer (`/shopify`), Hydrogen destination (`/hydrogen`), React bindings (`/react`), 2-way GA4/GTM adapter (`/ga4`), opt-in plugin bus (`/plugins`, 4 event phases plus lifecycle-only `utility` plugins), and in-app/inbox runtime (`/in-app`). CI holds each bundle to its gzip budget. |
| [`@archwayai/cmp`](packages/cmp/README.md) | `1.0.0` | Published on npm | Shopify Customer Privacy API on `window.Shopify.customerPrivacy`, region rules, Global Privacy Control, Google Consent Mode v2, IAB TCF v2.4 readiness, and a headless banner (vanilla and React). |
| [`@archwayai/pixel-config`](packages/config/README.md) | `0.1.0` | Workspace package (not yet published to npm) | Declarative Config-as-Code (`archway.pixel.config.v1`), runtime compiler, HTTP config API, zero-dependency CLI, stdio MCP server, and Agent Pack verifier (`agent-pack/`). |

## Design invariants

- **Zero third-party network calls:** Neither `@archwayai/pixel` nor `@archwayai/cmp` loads external scripts or contacts `shopify.com`, `shopifysvc.com`, or Google endpoints.
- **Consent-first buffering:** Events never touch browser storage before analytics consent is granted, and marketing click IDs are stripped or removed when marketing consent is off or withdrawn.
- **Strict bundle budgets:** `pnpm size` checks every ESM and IIFE bundle at gzip level 9 and fails CI when a build exceeds its budget.

## Documents

- [docs/event-spec.md](docs/event-spec.md): the event spec and how it differs from `measurement.v1`.
- [docs/compat.md](docs/compat.md): every Shopify, Hydrogen, Google, and ad-platform name used here, with its source URL and what is unverified.
- [docs/mapping.md](docs/mapping.md): Shopify, Hydrogen, and GA4 mapping tables.
- [docs/consent-record.md](docs/consent-record.md): the body the CMP posts to `recordConsent`, for collector implementations.
- [docs/collector-gaps.md](docs/collector-gaps.md): what the engine collector does not yet take.
- [docs/known-gaps.md](docs/known-gaps.md): what the pixel and the CMP do not do yet, found in the independent review of 2026-12-06.
- [docs/config-as-code-and-agent-pack.md](docs/config-as-code-and-agent-pack.md): declarative `archway.pixel.config.v1` Config-as-Code, CLI, MCP, and `agent-pack/` guide.

## Develop

```sh
pnpm install --frozen-lockfile
pnpm check      # typecheck, lint, unit tests, build, size budget, pack checks, Playwright E2E
```

Run `pnpm exec playwright install chromium` once before the first `pnpm e2e`.

## License

Apache-2.0. Node 24 LTS or 26 and pnpm 10. See [LICENSE](LICENSE), [NOTICE](NOTICE), [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md).
