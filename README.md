# archway-pixel

Archway Pixel and Archway CMP: first-party analytics and consent for Shopify-compatible storefronts, including Hydrogen shops that load no script from Shopify.

| Package | What it is |
|---|---|
| [`@archwayai/pixel`](packages/pixel/README.md) 3.1.0 | A vendor-neutral event core (`archway.event.v1`), a Shopify compatibility layer (`/shopify`), a Hydrogen destination (`/hydrogen`), React bindings (`/react`), a 2-way GA4/GTM adapter (`/ga4`), an opt-in plugin bus (`/plugins`, 4 event phases plus lifecycle-only `utility` plugins), and an in-app/inbox runtime (`/in-app`). CI holds each bundle to its gzip budget. |
| [`@archwayai/cmp`](packages/cmp/README.md) 1.0.0 | Shopify's Customer Privacy API on `window.Shopify.customerPrivacy`, region rules, Global Privacy Control, Google Consent Mode v2, IAB TCF v2.4 readiness, and a headless banner (vanilla and React). |
| [`@archwayai/pixel-config`](packages/config/README.md) 0.1.0 | Declarative Config-as-Code (`archway.pixel.config.v1`), runtime compiler, HTTP config API, zero-dependency CLI, stdio MCP server, and Agent Pack verifier (`agent-pack/`). |

## Documents

- [docs/event-spec.md](docs/event-spec.md): the event spec and how it differs from `measurement.v1`.
- [docs/compat.md](docs/compat.md): every Shopify, Hydrogen, Google and ad-platform name used here, with its source URL and what is unverified.
- [docs/mapping.md](docs/mapping.md): Shopify, Hydrogen and GA4 mapping tables.
- [docs/consent-record.md](docs/consent-record.md): the body the CMP posts to `recordConsent`, for collector implementations.
- [docs/collector-gaps.md](docs/collector-gaps.md): what the engine collector does not yet take.
- [docs/known-gaps.md](docs/known-gaps.md): what the pixel and the CMP do not do yet, found in the independent review of 2026-12-06.
- [docs/config-as-code-and-agent-pack.md](docs/config-as-code-and-agent-pack.md): declarative `archway.pixel.config.v1` Config-as-Code, CLI, MCP, and `agent-pack/` guide.

## Develop

```sh
pnpm install
pnpm check      # typecheck, lint, unit tests, build, size budget, Playwright page test
```

Run `pnpm exec playwright install chromium` once before the first `pnpm e2e`.

Apache-2.0. Node 24 LTS / 26 and pnpm 10. See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md), and [CHANGELOG.md](CHANGELOG.md).
