# Changelog

All notable changes to `@archwayai/pixel` and `@archwayai/cmp` are documented here.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and both packages adhere to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added
- `@archwayai/pixel` keeps the ad id of a landing and records each visit or new campaign URL as one whole touch (`{ id, at, landing_path, referrer_origin, campaign, click_ids }`). `parseCampaign` also returns `utm_id`, `ad_id` (the first valid of `fbadid`, `ad_id`, `tw_adid`), `adset_id`, `campaign_id` and `placement`; a value that is not 1 to 64 characters of `A-Z a-z 0-9 _ -` (an unfilled `{{ad.id}}`) is dropped.
- Events carry `context.campaign` (the current touch's, whole) and the new optional `context.touch`. `pixel.touches` reads the newest 10 touches (28 days), stored (with the session, in one record) only while analytics is allowed; their click ids only while marketing is. Withdrawing marketing removes the click ids from them, and withdrawing analytics removes them.
- The Shopify engine encoder sends the ad fields in `context.archway.ad` and the touch in `context.archway.touch`. Over its 8 KB cap it sheds `click_ids`, `campaign`, `touch` and `ad` in that order, and `consent` last: the touch and the ad fields never travel without the event's own consent block.

### Changed
- The session and its touches are one stored record (`archway_session`; the separate `archway_touches` key is gone). Every operation loads it, changes it and saves it, so two tabs never overwrite each other, an active tab keeps the session alive for an idle one, and a record that is gone starts a fresh session instead of being written back. Touches are kept in insertion order (newest 10), and one dropped more than 28 days from now in either direction.
- One matching rule for a touch: a URL with a click id is an existing touch when any touch of the session has an equal campaign and equal click ids; a URL with a campaign and no click id, when any touch has an equal campaign; otherwise it is a new touch. Known limit: the same ad with no click id, clicked again after another ad in one session, is not a new touch.
- A "no" captures nothing: no touch while analytics is denied, no click id (in memory either) while marketing is denied. Events queued or held before the answer move to the stored session as new event objects (session, sequence, kept touch); none is changed in place. A "retry" from a request that began before a withdrawal does not requeue, and requeued events lose their click ids while marketing is not allowed. Only the first touch of a page load records `document.referrer`. Damaged stored data (a time that is not a 4-digit-year ISO time, a sequence that is not a whole number) is dropped on restore, and a value cut at 256 characters never ends in half a character.
- `placement` alone is not a campaign. After a late yes, moved events also take the kept client id, only the page's current session is replayed, and a failed save keeps what the page held. The same-page exception applies only to the URL that made the touch, and changes the session-wide click ids only when that touch is the current one. The answer is read again on `pageshow` and when the tab becomes visible. `_fbp` and `_fbc` are not written while analytics is denied. The TypeScript `lib` is ES2022, the build target, so a newer array method is a compile error.
- `@archwayai/cmp`: `getState()` (and the Shopify-compatible reader) refreshes from the shared consent cookie first, so a tab restored from the back/forward cache, or one that did not save the last answer, no longer answers from an old copy.
- `@archwayai/cmp`: one `sync()` reads the shared cookie before every read of the state and every save. A new answer or objection from another tab is told once to listeners, `archway:consent`, `onChange` and Google Consent Mode, and is not recorded again. A refusal under another policy revision still counts as a refusal (its grants do not count), so a tab never falls back to all-granted defaults over it. The stored Global Privacy Control objection and its time are refreshed with the choice, and a partial save keeps them.
- `@archwayai/pixel`: the answer is read again before each event and each request, and checked before each subscriber and each replayed event: with analytics withdrawn nothing more is delivered, and with marketing withdrawn later subscribers get no click ids (Shopify layer included). A write failure removes the record only when it may still hold click ids. The landing-path rule finds the private segment after any locale prefix, and leaves `/products/...`, `/collections/...`, `/pages/...` and `/blogs/...` paths whole.
- `@archwayai/pixel`: an answer that becomes unknown stops all writes at once (the stored record is left, queued events wait). A subscriber that withdraws consent inside an event is honoured before the event is queued. A record that cannot be rewritten without click ids is removed. `touch.landing_path` is cut at the account, orders, checkouts or cart segment (`context.page_path` is unchanged). The same-page exception is cleared whenever a different URL is captured. On a late yes, click ids join the session set only from touches the replay inserted, and a replayed Shopify event carries the core event's client id and sequence. Two tabs that write in the same instant can still repeat a sequence number or lose one touch.
- `context.click_ids` is still one session-wide set, but a newer value for the same key now replaces the older one and the other keys are kept. Before, the first value of a key won for the whole session.
- The campaign is no longer merged field by field across a session: a new touch replaces it whole. A session stored before this change keeps its click ids but not its old UTM block.
- Size budgets of `@archwayai/pixel` raised (see `scripts/size-budget.mjs`).

### Fixed
- `@archwayai/cmp`: a refusal made under another policy revision is no longer lifted by a partial save. After a withdrawal under revision 1, saving only `preferences` under revision 2 keeps analytics and marketing off; only an explicit yes for a category (Accept all, or that category switched on) lifts its refusal. One rule, `withRefusals`, serves the save, the derived state and the merge of refusals.
- `@archwayai/cmp`: the reopened banner shows the categories that apply now (a refusal of another revision, and a Global Privacy Control objection, are off), not the stored choice.
- `@archwayai/cmp`: Google Consent Mode gets an `update` on a fresh page whenever the effective categories differ from the defaults, also when no choice was saved under this revision. It is still sent once per change.
- `@archwayai/cmp`: loading a new revision with Global Privacy Control on no longer erases an earlier refusal when the objection's time is refreshed in the cookie.
- `@archwayai/pixel`: a replay of held events asks the answer before every subscriber that waited for consent, so one that comes after a callback that withdrew analytics hears nothing. The test that expected that delivery (`touches-consent.test.ts`, replay) is corrected.
- `@archwayai/pixel/shopify`: a custom pixel starts once, also when the read of the answer itself finds a yes that another tab saved.
- `@archwayai/pixel`: `pixel.consent` reads the answer again, so the Shopify layer's fallback delivery of an event the core does not take (a checkout with no order id) no longer reaches a subscriber after another tab withdrew analytics.
- `@archwayai/pixel`: an event no longer carries the private code in the path of an account, order, checkout or cart page. `context.page_path` (also on an event the pixel refuses) goes through the rule that already cut `touch.landing_path`: on `/account/reset/<id>/<token>`, `/orders/<token>`, `/<shop number>/checkouts/<token>` or `/cart/c/<token>`, with or without a locale prefix, it is `/account`, `/orders`, `/<shop number>/checkouts` or `/cart`. Before, the full path went to the collector, to `pixel.subscribe`, to `ga4DataLayer` and into the Shopify engine body. `context.page_title` is left out on those pages too (an order page title can hold the order number). Pages such as `/products/…`, `/collections/…`, `/pages/…` and `/blogs/…` are unchanged.
- **Effect on reports.** Page views on these pages still count, but they group by the shorter path: every page under `/account` (reset, activate, addresses, orders) is one `/account` row, every order status page is `/orders`, every checkout step of a shop is `/<shop number>/checkouts`, and every cart link is `/cart`. A report that told these pages apart by path now needs another field.
- `@archwayai/pixel/in-app`: a campaign's `urlGlob` is still matched on the real path of the page (for example `/account/orders*`). The real path is read on the page and is never sent.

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
