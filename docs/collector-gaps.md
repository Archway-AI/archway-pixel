# Collector gaps

What the pixel sends that the baseline Shopify-compatible collector validation contract does not yet take,
store or enforce. Each item names what the pixel does today (the engine encoder, `packages/pixel/src/shopify/engine.ts`) so collector
implementations can close it. The encoder's tests run every body it produces through a standalone copy of the collector's `parseBatch` and `redact` (`test/support/engine-collector.ts`).

The body the encoder sends today:

```jsonc
{ "token": "…", "sentAt": "ISO",
  "consent": { "analytics": true, "marketing": false, "preferences": true, "sale_of_data": true },
  "events": [{ "event_id": "…", "name": "product_viewed", "timestamp": "ISO", "clientId": "…", "sessionId": "…",
               "context": { "document": {…}, "navigator": {…}, "window": {…},
                            "archway": { "v": 1, "protocol": "archway.event.v1", "core_event_id": "…", "sequence": 3, "user_id": null,
                                         "consent": {…the event's consent block…}, "click_ids": {…}, "campaign": {…}, "client_id_source": "created" } },
               "data": { "productVariant": {…} } }] }
```

At most 100 events and 512 KB per request (the pixel clamps `batchSize` to 100). `event_id` is the core event's UUID, except `checkout_completed`, which is `purchase_<order id>`.
`context` is built from the core event (its page path, referrer origin, title, user agent and locale), not from the window at send time, because a batch can be sent on another
page. It has no query string. The window's size is read from the live window when the batch is encoded, so it is approximate.

| # | Gap | What the pixel does meanwhile | Engine work |
|---|---|---|---|
| 1 | `name` must be one of 13 standard names. `alert_displayed`, `ui_extension_errored`, custom events and core events with no Shopify name (`lead_submitted`, `video_*`, `coupon_*`, `promotion_*`, a search or recommendation product list) are rejected as "name is not a standard event". `identify`, `alias`, `group` and consent-change events have no name at all. | The encoder drops them before sending, so a batch of only these sends nothing (the encoder returns `null`). They stay on the page for subscribers. | Accept `alert_displayed` and `ui_extension_errored`; decide whether custom and non-Shopify core events are collected. The core spec (`archway.event.v1`) can carry all of them, which is why `encode: "archway"` exists. |
| 2 | Only `consent.analytics === true` is read. The pixel also sends `marketing`, `preferences` and `sale_of_data`. They are ignored and not stored. | Sends all four categories on every batch. Each event also carries its own consent block in `context.archway.consent`. | Store the categories with each event (or per client id) so Connections can enforce "Meta needs marketing" server-side. Require `analytics === true` as today. |
| 3 | Click ids, `_fbc`, `_fbp`, UTM fields, the core event id and sequence, the user id and the client-id source have no field. | Sends them in each event's `context.archway`. `click_ids` is present only when marketing was allowed at capture. Keys: `gclid gbraid wbraid fbclid fbc fbp ttclid epik sccid msclkid twclid rdt_cid aleid alart`. They survive only as part of the `context` JSON. | Promote `context.archway` to columns or an identity table; keep it out of `redact`. |
| 4 | `context` is capped at 8 KB. Click ids (up to 512 characters each), the campaign and the consent block can exceed it. | The encoder sheds `click_ids`, then `campaign`, then `consent` from `context.archway` until the context fits. An event whose context still does not fit is dropped. | Raise the cap for `context.archway`, or store it apart from `context`. |
| 5 | `redact` drops any key named `name`, `token`, `customer`, `zip`, `company` (and the other personal keys) at any depth, in `context` and in `data`. | The pixel never sends personal data, so the list costs it three things: the UTM campaign name (a key named `name`) is sent as `campaign.campaign`; the checkout `token` is lost; `order.customer` is dropped, so `isFirstOrder` is also sent as `context.archway.is_first_order`. A product's `title` is not affected. | Confirm the list is intended and exempt `context.archway`. A custom event with a `name` key would lose it. |
| 6 | `data` is capped at 32 KB. | The encoder drops an event whose data is over the cap (a cart of hundreds of lines). | Raise the cap or accept truncated line lists. |
| 7 | The response is `202 { accepted, duplicates, rejected }`. | The pixel does not read `rejected`, so an event the engine refuses (a clock more than 5 minutes ahead, an event older than 7 days) is lost without a trace. | Return a status the pixel can act on, or per-event receipts (event-spec.md, difference 11). |
| 8 | Nothing sets `_archway_cid`. The pixel reads it first and writes its own only when analytics is allowed and none exists. | Falls back to a script-set cookie (1 year, `SameSite=Lax`, `Secure` on https). Safari caps script cookies; a server cookie lasts longer. `context.archway.client_id_source` says which it was: `cookie`, `created` or `memory`. | Set `_archway_cid` (not HttpOnly, so the pixel can read it) from a first-party response: the HTML response of the storefront, or the 202 of `/api/collect` when the request carries none. The collector must be same-site with the storefront for that cookie to be first party. **Also set `_archway_cid_server=1` beside it.** That marker is the only thing that tells the pixel the id is the server's: when the visitor withdraws analytics, the pixel removes `_archway_cid` (and `_fbc`, `_fbp`) on whatever page it was written, unless the marker is there. A cookie with no marker is treated as the pixel's own, so a lost marker fails toward removal. |
| 9 | The checkout analytics script writes `archway_cid`, without the underscore. | The pixel reads `_archway_cid`, then `archway_cid`, and writes only `_archway_cid`. | Rename the checkout script's cookie to `_archway_cid`. |
| 10 | CORS: the collector answers `access-control-allow-origin: *`. A credentialed cross-origin fetch is refused against `*`. | Requests use `credentials: "same-origin"`. A cross-origin collector therefore sees no cookies and cannot set one. | Serve the collector on the storefront's own origin or a same-site subdomain. |
| 11 | No consent-record endpoint exists. | The CMP's `recordConsent` hook posts the body in `docs/consent-record.md` to a configurable URL. | Build `POST /api/consent` backed by an append-only consent log (see `docs/consent-record.md`). |
| 12 | Region is not a field. | The CMP sends it in the consent record. The pixel sends it in `context.archway.consent.region` when the CMP knows it. | Optionally read the edge's geo header and store it per event. |
| 13 | `purchase_<orderId>` as `checkout_completed`'s `event_id`. | The encoder uses `purchase_<order id>` so the server's `orders/paid` report shares the id. A Shopify order gid (`gid://shopify/Order/123`) is reduced to its number, because an id may not hold a slash. | Confirm the server-side `orders/paid` handler still reports `purchase_<order legacy id>`. |
