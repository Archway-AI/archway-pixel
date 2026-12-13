# Known gaps

Found in the independent review of 2026-12-06 and left open on purpose. Each says what happens today.

| # | Gap | What happens today | Why it is open |
|---|---|---|---|
| 1 | The custom-pixel host is not a sandbox (review L5). | `runCustomPixel` runs the code on the page with full DOM and cookie access, and a source string needs `unsafe-eval`. It is off unless you call it. (The `Object.prototype` lookup bug in `analytics.ts` and `ga4.ts` is fixed.) | A sandboxed host is a later step. Documented in `packages/pixel/README.md`. |
| 2 | `consentId()` and `getTrackingConsentMetafield()` are missing when Shopify's script is not on the page (review L3). | The CMP installs `window.Shopify.customerPrivacy` without them, so a theme that calls either gets a `TypeError`. When Shopify's script is on the page and the CMP wraps it, both fall through to Shopify. `setTrackingConsent` returns a rejected promise on error. `regionOf` in the pixel splits only four-letter regions (`USCA`), so Shopify's `IEL` and `GBENG` pass through unsplit. | The consent id and the metafield need a collector-side record the CMP does not have yet (`docs/consent-record.md`). |
| 3 | Events captured before the answer carry a fresh session id (review L4). | If the pixel runs before consent is known, a returning visitor's first events get a new session id. The stored session is read only after analytics is allowed, so later events carry the stored id. The collector sees one visit as two sessions. | Reading the stored session before consent would read storage before an answer, which the pixel does not do. |
| 4 | The browser does not check required properties. | A documented event with a missing required property (a `checkout_started` with no `products`) is queued. The engine encoder drops it alone (`docs/collector-gaps.md`). | The browser checks the name, `*_minor` and `currency` only (`docs/event-spec.md`). |
| 5 | Meta cookies written by a Meta pixel are removed too. | On withdrawal of marketing or analytics the pixel removes `_fbc` and `_fbp` whichever script wrote them, because it cannot tell. | Fails toward privacy. |
| 6 | The engine checkout script's `archway_cid` is never removed. | The pixel reads it and never writes or deletes it (`docs/collector-gaps.md` row 9). | The checkout script owns it. |
