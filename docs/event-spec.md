# Archway Event Spec 1

The vendor-neutral event contract of `@archwayai/pixel`. It serves commerce, lead-generation, SaaS and content sites. Shopify compatibility is a layer on top
(`@archwayai/pixel/shopify`, mapping tables in [compat.md](compat.md)); it is not the core.

**One definition.** `packages/pixel/src/spec/schema.ts` (zod) is the source. The TypeScript types and the published JSON Schema (`dist/schema.json`, exported as
`@archwayai/pixel/schema.json`) are generated from it. A test validates every event the pixel produces against it.

Protocol version: `archway.event.v1`. Schema id: `https://schemas.archwayai.com/event-spec/1/event.json` (an identifier; not necessarily hosted).

## Origin: measurement.v1

The core evolved from the earlier `measurement.v1-draft.1` proposal. Field names are the same wherever the proposal has one: `protocol_version`, `event_id`, `occurred_at`,
`tenant_id`, `source`, `environment`, `build`, `event_name`, `identity.{instance_id, session_id, user_id}`, `context.{page_path, referrer_origin}`,
`consent.{policy_revision, analytics_storage, ad_storage, ad_user_data, ad_personalization}`, `properties`, `value_minor` and `currency`,
`operation_id`, `cart_id`, `flow_id`, `conversion_key`, `order_id`. Event names `page_view`, `product_added` and `purchase_observed` are the proposal's.

### Deliberate differences

| # | measurement.v1 | Archway Event Spec 1 | Why |
|---|---|---|---|
| 1 | `protocol_version` is `measurement.v1-draft.1` | `archway.event.v1` | A new, versioned contract that the proposal's draft cannot carry. Same field. |
| 2 | Three events: `page_view`, `product_added`, `purchase_observed` | 31 documented events in five families, plus custom events | The pixel serves commerce, lead-gen, SaaS, content, messaging, and experimentation sites; Shopify's standard events must be representable. |
| 3 | No `type`, no verbs | `type` is `track`, `page`, `screen`, `identify`, `alias`, `group` or `consent` | Segment-style verbs; `page` always has `event_name` `page_view` and `screen` always has `event_name` `screen_view`. |
| 4 | No `sequence` | `sequence`: order within the session, from 1 | Server-side ordering when timestamps tie. |
| 5 | `consent` has four tri-state purposes and `policy_revision` | Adds `functionality_storage` and `sale_of_data` (tri-state), `consent_scope`, `region`, `source`, `gpc` | Shopify's Customer Privacy API has `preferences` and `sale_of_data`; the earlier consent contract has the four-value `consent_scope` (`marketing`, `analytics`, `unknown`, `denied`). All additions are optional except `consent_scope` and `source`. |
| 6 | `consent` is one block per event | Each event keeps the consent at capture. The batch also carries `consent`: the answer that released it | A visitor in an opt-in region answers after the first events exist. Those events wait in memory (never in storage) and carry `unknown`; the batch says what released them. |
| 7 | `context` is `{page_path, referrer_origin}` | Adds optional `page_title`, `campaign` (UTM fields and ad ids), `touch`, `click_ids` (only when marketing consent was on at capture), `user_agent`, `locale`, `library` | Attribution and diagnostics. No query string or fragment is ever in the core context, and `page_path` and `page_title` are cut on account, order, checkout and cart pages (see the touch rules below). |
| 8 | `event_id` is a bare lowercase UUID, distinct for browser and server | Same. The browser and server share `conversion_key` (`order:<order_id>`), not `event_id` | The proposal's rule. The Shopify encoder for today's engine collector sets `event_id` to `purchase_<order id>` because that collector's contract dedupes on it (see collector-gaps.md, item 10). |
| 9 | Identity: no `traits` | `identify` carries `properties.traits`; `identity.user_id` is set on later events | Segment-style identify. Traits must not hold email or phone; hashing is the server's job (Connections). |
| 10 | Structural schema is JSON Schema only; "do not duplicate in Zod" | The zod definition is the source and the JSON Schema is generated from it | One source for types, validation, tests and the published schema. The proposal's concern was a second hand-written copy; there is none here. |
| 11 | Receipts: per-event `accepted` / `retryable` / `permanent_rejection` | Not implemented. The batch has a client `request_id`. The engine collector returns `{accepted, duplicates, rejected}`, which is not per-event durable acceptance | Listed in collector-gaps.md. The pixel retries a whole batch on a retryable status and keeps `event_id` unchanged. |
| 12 | `source`, `tenant_id`, `build`, `environment` required | Same, with defaults `web`, `default`, `0`, `production` from config | `tenant_id` stays an untrusted public label; the collector assigns the real tenant. |
| 13 | Queues must not store prohibited data to send after a later grant | Same: before an answer, events are held in memory only; the client id, session and storage are written only after analytics is allowed | |

## Envelope

```jsonc
{
  "protocol_version": "archway.event.v1",
  "event_id": "0f8fad5b-d9cb-469f-a165-70867728950e",   // bare lowercase UUID
  "occurred_at": "2026-12-06T18:04:05.000Z",
  "sequence": 3,
  "tenant_id": "shop-1", "source": "web", "environment": "production", "build": "2026.12.1",
  "type": "track", "event_name": "product_added",
  "identity": { "instance_id": "…", "session_id": "…", "user_id": null },
  "context": { "page_path": "/products/hat", "referrer_origin": "https://www.google.com", "page_title": "Hat",
               "campaign": { "source": "news", "ad_id": "ad_123" }, "touch": { "id": "…", "at": "2026-12-06T18:01:00.000Z", "landing_path": "/products/hat", "referrer_origin": null },
               "click_ids": { "gclid": "…", "fbc": "fb.1.…", "fbp": "fb.1.…" },
               "user_agent": "…", "locale": "en-US", "library": { "name": "@archwayai/pixel", "version": "3.1.0" } },
  "consent": { "policy_revision": "2026-12", "analytics_storage": "granted", "ad_storage": "granted", "ad_user_data": "granted", "ad_personalization": "granted",
               "functionality_storage": "granted", "sale_of_data": "granted", "consent_scope": "marketing", "region": "US-CA", "source": "cmp" },
  "properties": { "product": { "product_id": "gid://shopify/Product/1", "price_minor": 1999, "quantity": 1 }, "currency": "USD" }
}
```

A request is `{ protocol_version, request_id, token?, sent_at, consent, events[1..100] }`.

## Money

Amounts are integer minor units: `value_minor: 1999, currency: "USD"` is 19.99 US dollars. Names end in `_minor`. An event has one `currency`. Exponents:
JPY, KRW, VND, CLP and the other zero-decimal currencies have none; KWD, BHD, OMR, JOD, TND, IQD, LYD have three; every other currency has two
(`toMinor`, `toDecimal` in `@archwayai/pixel`). Shopify's `MoneyV2` is a decimal; the Shopify layer converts.

## Verbs

| Verb | `type` | `event_name` | `properties` |
|---|---|---|---|
| `pixel.track(name, props)` | `track` | one of the documented names | the documented props |
| `pixel.custom(name, props?)` | `track` | a name of your own (not a documented one) | free-form |
| `pixel.page(props?)` | `page` | `page_view` | `{ name?, category? }` |
| `pixel.screen(props?)` | `screen` | `screen_view` | `{ name?, category? }` |
| `pixel.identify(userId, traits?)` | `identify` | `identify` | `{ traits? }`; sets `identity.user_id` on later events |
| `pixel.alias(userId, previousId?)` | `alias` | `alias` | `{ previous_id }` |
| `pixel.group(groupId, traits?)` | `group` | `group` | `{ group_id, traits? }` |
| (automatic) | `consent` | `consent_changed` | `{ action }`; sent when the visitor's answer changes after start |

## Event families

Names and properties are in `schema.ts` (`commerce`, `lifecycle`, `content`, `messaging`, `experiment`) and in `dist/schema.json` under `properties`.

- **Commerce** (a superset of Shopify's standard events and GA4's ecommerce list and promotion events): `product_viewed`, `product_list_viewed` (a collection, category,
  search result or recommendation; `list_type` says which), `product_list_item_selected`, `promotion_viewed`, `promotion_selected`, `search_submitted`, `product_added`,
  `product_removed`, `product_added_to_wishlist`, `cart_viewed`, `coupon_applied`, `coupon_removed`, `checkout_started`, `checkout_contact_info_submitted`,
  `checkout_address_info_submitted`, `checkout_shipping_info_submitted`, `payment_info_submitted`, `purchase_observed`, and `refund_issued` (server-only: the browser pixel refuses it).
- **Lifecycle and lead**: `user_signed_up`, `user_logged_in`, `lead_submitted`, `form_submitted`.
- **Content**: `video_started`, `video_progress`, `video_completed`, `file_downloaded`.
- **Messaging**: `message_impression`, `message_clicked`, `message_dismissed`.
- **Experiment**: `experiment_exposed`.
- **The taxonomy is closed.** `pixel.track` takes only the names above (`EVENT_NAMES`). A custom event goes through `pixel.custom(name, props)`, and its name is a letter followed by up to 63 letters, digits and `_ . : -` that is not one of the documented names (Shopify's `my_app:thing` fits). So a misspelled documented name cannot become a custom event by accident.
- **The schema binds the families.** In `schema.ts` and in `dist/schema.json`, an event with a documented name must carry its documented properties. The custom branch is a name pattern that excludes the documented names, with free-form `properties`.
- **The browser checks three things** before it queues an event (`src/spec/validate.ts`): the name, every `*_minor` is a non-negative integer, and every `currency` is an ISO 4217 code in capitals (the list is `ISO_4217`: the active national currencies of SIX's ISO 4217 "list one", no funds or metals, plus nine withdrawn codes that Shopify's `CurrencyCode` still lists, so a store on one is not dropped silently). zod stays out of the bundle, so a test holds these hand-written checks to the schema. An invalid event is dropped alone: it is not queued, numbered or published, and the rest of the batch goes. A console warning says why unless `environment` is `production` (set `debug: true` to force it). The browser does not check required properties; the collector does.

`purchase_observed` is what the browser saw. It is an observation, never the financial fact; the server's order is.

## Consent block

The pixel reads consent from `window.Shopify.customerPrivacy` (Archway CMP, Shopify's own script, or any CMP that writes to it). Mapping from the four categories:

| Customer Privacy API | Spec field | Rule |
|---|---|---|
| `analyticsProcessingAllowed()` | `analytics_storage` | granted / denied; `unknown` while the answer is pending |
| `marketingAllowed()` | `ad_storage` | granted only if marketing is allowed and GPC is off |
| `marketingAllowed()` and `saleOfDataAllowed()` | `ad_user_data`, `ad_personalization` | granted only if both are allowed and GPC is off |
| `preferencesProcessingAllowed()` | `functionality_storage` | |
| `saleOfDataAllowed()` | `sale_of_data` | denied when GPC is on |
| (derived) | `consent_scope` | `unknown` (no answer), `denied` (analytics no), `analytics` (analytics yes; marketing no, or GPC, or a sale-of-data opt-out), `marketing` |

"The answer is pending" means analytics is not allowed and `shouldShowBanner()` is true. Every read is guarded: an error or a missing API is "no signal", never a grant.
Gating: no request leaves the browser until analytics is allowed. Click ids are in an event only when `ad_storage` was granted at capture.

## What stays out of the core

Shopify names and shapes (`@archwayai/pixel/shopify`), GA4 names (`@archwayai/pixel/ga4`), the collector's encoding for the engine, vendor tags, and any server-side
destination mapping (Archway Connections).

## Touches and ad ids

A touch is one visit or one new campaign URL. One rule decides it. A URL with no campaign, ad or click parameter makes a touch only when the session has none. A URL with a click id is an existing touch when any touch of this session has an equal campaign and equal click ids. A URL with a campaign but no click id (the site cleaned the address bar, or marketing is not allowed) is an existing touch when any touch of this session has an equal campaign, whatever click ids that touch has, so the click id is kept. An existing touch changes nothing: there is no new entry, and the current touch stays the one inserted last. Any other URL with parameters inserts a new touch. So `&page=2` is a new touch, a reload is not, and the same campaign with a new click id is. If marketing returns and the URL has click ids but the older touch lost its own, that is a new touch.

**Accepted limit.** The same ad with no click id, clicked again after another ad in one session, is not a new touch: it equals an earlier touch, and the other ad stays the current one. Only a click id or another campaign value tells the two clicks apart.

- `context.campaign` holds the UTM fields and the ad fields of the current touch, whole. A new touch replaces it; nothing is filled in from an older touch. The ad fields are `utm_id`, `ad_id`, `adset_id`, `campaign_id` and `placement`. `ad_id` is the first valid value of `fbadid` (Meta), `ad_id` and `tw_adid` (X). A value is valid when it is 1 to 64 characters of `A-Z a-z 0-9 _ -`, so an unfilled macro such as `{{ad.id}}` is dropped, and the event is kept. `placement` is read only together with a UTM field or another ad parameter: an internal link with `?placement=hero` alone is not a campaign and starts no touch.
- `context.touch` is `{ id, at, landing_path, referrer_origin }` for the current touch. `referrer_origin` is null when the referrer is on the same site (the same host, or both inside `cookieDomain`). Only the first touch of a page load has one: a later touch in the same load would only repeat the page before it.
- `context.click_ids` stays a session-wide set, for ad-platform matching. **Changed:** a newer value for a key now replaces the older one, and the other keys are kept. Before, the first value of a key won for the whole session. The set is not tied to one touch: use the touch's own click ids (`pixel.touches`) for credit.
- `campaign` and `touch` are analytics data. They are in an event only while analytics is allowed. The queue is emptied when analytics is withdrawn, so no queued event keeps them.
- One record. While analytics is allowed, `localStorage` key `archway_session` holds the session and its touches, and it is the truth. Every operation (a touch, a sequence number, a consent change) loads the record, applies one change and saves it at once; a tab never writes its own memory over what another tab wrote. The session is idle when the stored `last` is 30 minutes old, so a tab that is active keeps the session alive for an idle one. If storage cannot be used, the record stays in memory. If the record is gone after it was written (another tab withdrew analytics, or the visitor cleared it), the next operation starts a new session with no touches and never writes the old history or click ids back.
- History: `pixel.touches` lists the newest 10 touches of the record, newest first. Order is the order they were inserted in, not their time, and the current touch is the one inserted last in the session. A touch more than 28 days from now, past or future, is dropped. Each stored touch carries its session id (`sid`), which is internal and not in events or in `pixel.touches`. A touch's click ids are stored and returned only while marketing is allowed. Withdrawing marketing removes them from the record; granting it again on a page that was already storing first removes what other tabs stored under the "no". Withdrawing analytics removes the record.
- A "no" captures nothing. While analytics is denied no touch is made, and a later "yes" starts from that moment. While marketing is denied no click id is read, in memory either. When the consent changes on a page whose URL did not, the allowed click ids go back on the touch that page load made (found by its id, not by comparing values), and only while the current URL is the one that made it: a URL that matches another touch (Back in a single-page app) clears this. The session-wide click ids change only when that touch is the current one, so an older tab saving consent again does not put its ids over a newer touch's. If the page made no touch, the normal rule applies. Before the visitor answers, touches and click ids are held in memory for that page.
- A late "yes". When a live session is stored, this page's touches are replayed in order through the same rule (a touch with no parameters is the stored session's current touch), and the events still queued or held move to the stored session as new event objects: its session id, its client id, its sequence (the stored one plus the event's own number, the session continues from that total), and the kept touch with its campaign. Only the touches of the page's current session are replayed: an earlier session of the same page load, ended by idle time, is not. No event is changed in place; the queue and the held list share the new object. A listener that asked for every event at once (`consentExempt`) has already heard the temporary session id and touch; it is not told again.
- The visitor's answer is read again before each event is captured and before each request is sent (once for each, never in a loop), on `pageshow`, and when the tab becomes visible, so a tab does not act on an old "yes" after another tab withdrew it, even a tab that stays visible. An unchanged answer does nothing: no event and no write. Before each subscriber, and before each replayed event, the answer the pixel holds is checked again (a local change updates it at once; `pixel.consent` reads it again, as does the Shopify layer before it delivers an event the core did not take): with analytics withdrawn nothing more is delivered to a subscriber that needs consent, and with marketing withdrawn later subscribers get the event without click ids. The Shopify layer applies the same check. The listeners are removed by `destroy()`. While analytics is denied, `_fbp` and `_fbc` are not written, even when marketing is allowed.
- A landing path that can hold a secret is cut. For `account`, `orders`, `checkouts` and `cart` paths, `touch.landing_path` keeps only the path up to that first segment. Up to two prefixes may come before it: a locale in any form (`/en-us`, `/zh-Hant-TW`, `/es-419`) and a numeric shop number. So `/zh-Hant-TW/account/reset/123/token` is `/zh-Hant-TW/account`. A path such as `/products/account-kit` or `/collections/orders` is not cut, and every other path stays whole. The same rule is applied to a stored touch when it is read. The same rule cuts `context.page_path` (on every event, also one the pixel refuses), so these pages are one row each in a report: `/account`, `/orders`, `/<shop number>/checkouts`, `/cart`. `context.page_title` is left out on a cut path, because an account, order or checkout title can hold a name or an order number. The page view is still sent. Only the path and the title change; paths such as `/products/…`, `/collections/…`, `/pages/…` and `/blogs/…` are sent whole. The real path stays on the page, and `@archwayai/pixel/in-app` reads it to match a campaign's `urlGlob`. The query string and the fragment are never in `page_path`.
- The answer becomes unknown again. At once, nothing more is written: the stored record is left as it is (it is not read over or removed), the page carries on in a new session in memory, and events captured before the answer are held, not sent. A later "yes" replays the page's touches into the stored session as for a first answer.
- A subscriber can change the answer while an event is captured. The pixel looks again before it queues the event: with analytics withdrawn the event is not queued, and with marketing withdrawn the queued copy has no click ids.
- A record that cannot be written (storage full, or blocked) is removed only when marketing is not allowed and the stored record may still hold click ids, so withdrawn ones never survive. With analytics alone, and a record without click ids, the existing record stays. The page keeps its session in memory.
- On a late "yes", the session-wide click ids change only from the touches the replay inserted; a touch that already exists in the stored session adds nothing. A Shopify event replayed after it moved has the same client id and sequence as the core event with that event id.
- Two tabs that write in the same instant can repeat a sequence number or lose one touch: `localStorage` has no synchronous lock. Event ids stay unique (`docs/known-gaps.md`, row 10).
- In flight. A request that began before analytics was withdrawn and answers "retry" does not put its events back. Events put back while marketing is not allowed (or after it was withdrawn during the request) lose their click ids.
- Damaged or old stored data is read field by field. A touch with a bad id, session id or time (the time must be `YYYY-MM-DDTHH:mm:ss.sssZ`) is dropped; a sequence that is not a whole number from 0 up counts as 0; a bad ad id, UTM value or click id is dropped from it. Nothing the event schema refuses reaches an event.
- A session stored before this change has no touches (the old `archway_touches` key is ignored). It is read as it is: its click ids carry on, its old UTM block is not carried over, and the next page view starts a touch. A value cut at 256 characters never ends in half a character.
