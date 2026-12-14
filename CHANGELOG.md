# Changelog

All notable changes to `@archwayai/pixel` and `@archwayai/cmp` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and both packages adhere to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [3.1.1] - 2026-12-14 (`@archwayai/pixel`)

### Changed
- Added a lazy Shopify subscriber translation guard in `@archwayai/pixel/shopify` so storefront events skip unnecessary Shopify payload translation and context serialization when consent is already decided and no Shopify web-pixel subscribers are registered, while preserving pre-consent replay and byte-identical wire output.
- Added cross-spec conformance coverage against `@archwayai/connections-spec@^0.2.0` (root `devDependencies` only; `@archwayai/pixel` and `@archwayai/cmp` remain zero-runtime-dependency pure TypeScript/ESM packages) and verified `VERSION` stays synced with `package.json`.

## [3.1.0] - 2026-12-13 (`@archwayai/pixel`)

### Added
- Aligned `@archwayai/pixel` with `archway.event.v1`, adding `screen()` tracking, messaging/experiment event families, and poison-ID guards across `identify()` and `alias()`.
- Added opt-in subpath `@archwayai/pixel/plugins`: plugin bus with 4 event-processing phases (`before`, `enrichment`, `destination`, `after`) plus lifecycle-only `utility` plugins (`load`/`unload`), serialized per-name lifecycle management, live consent-revocation redaction, and async-safe `ctx.deregisterSelf` / `ctx.replaceSelf`.
- Added opt-in 2-way GTM `dataLayer` source support and provenance tracking in `@archwayai/pixel/ga4`.
- Added opt-in subpath `@archwayai/pixel/in-app` for in-app messaging and notification inbox state.

### Fixed
- Guarded prototype-chain lookups in Shopify analytics and GA4 helpers.
- Forwarded `screen()` through Shopify analytics and sanitized implicit `alias()` previous-ID fallbacks.

## [3.0.0] - 2026-12-11 (`@archwayai/pixel` 3.0.0, `@archwayai/cmp` 1.0.0)

### Added
- Prepared `@archwayai/pixel@3.0.0` and `@archwayai/cmp@1.0.0` for public Apache-2.0 distribution on `npmjs.org`.
- Added Node 24 LTS + Node 26 CI verification matrix, SHA-pinned workflows, operator-gated `release.yml`, `NOTICE`, `SECURITY.md`, `CONTRIBUTING.md`, and `pack:check` tarball manifest checks.

### Changed
- Standardized public package scopes to `@archwayai/pixel` and `@archwayai/cmp` (including event/consent record `library.name` fields).
- Aligned root `engines.node` and `.nvmrc` to Node 24 LTS (`>=24.0.0`).
