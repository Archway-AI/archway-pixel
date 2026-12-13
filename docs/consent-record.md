# Consent record (`archway.consent_record.v1`)

`@archwayai/cmp` can send each consent decision to an endpoint URL that the site configures. **The CMP does not provide a receiving endpoint or storage sink** — your application or collector must supply an endpoint backed by an append-only consent log. This page defines the wire contract for that endpoint.

## Transport

- The default endpoint is none. With no endpoint, the CMP sends nothing.
- Configure it with `recordConsent: "https://…"` or `recordConsent: { endpoint, loads }` in `ArchwayCMP.init()` / `createCmp()`, or with `data-record-endpoint` on the script tag.
- Method `POST`. The body is one JSON object, sent as `text/plain;charset=UTF-8` so that a cross-origin call needs no CORS preflight. The server must parse the body as JSON whatever the content type says.
- The CMP uses `navigator.sendBeacon(endpoint, blob)` first. If that is missing, throws or returns `false`, it uses `fetch(endpoint, { method: "POST", keepalive: true, credentials: "same-origin" })`. The CMP ignores the response and never retries. A lost record does not change the visitor's consent; the `_archway_consent` cookie still holds it.
- The endpoint must deduplicate on `request_id`, because the browser can deliver a beacon twice.

## When a record is sent

| `action` | Sent when |
| --- | --- |
| `accept_all` | The visitor accepts every category (banner, or `setTrackingConsent` with all four `true`). |
| `reject_all` | The visitor rejects every optional category. |
| `custom` | The visitor saves a mix of categories. |
| `withdraw` | The visitor withdraws earlier consent (everything optional off). |
| `gpc` | The page first observes Global Privacy Control, or observes it again after the stored 180-day objection lapsed. Sent at page start. |
| `load` | A stored choice is read on a page view. Sent only when `recordConsent.loads` is `true`. |

## Body

Every field is always present. Fields that can be unknown are `null`.

```json
{
  "schema": "archway.consent_record.v1",
  "request_id": "0b6f5c3e-2f61-4c55-9a3e-2f1d8c7b9a10",
  "occurred_at": "2026-12-06T12:00:00.000Z",
  "shop": "example.myshopify.com",
  "tenant": "tenant_123",
  "client_id": "4c0e1d2a-…",
  "customer_id": "gid://shopify/Customer/9",
  "action": "custom",
  "source": "banner",
  "categories": { "analytics": true, "marketing": false, "preferences": true, "sale_of_data": false },
  "choice": { "analytics": true, "marketing": false, "preferences": true, "sale_of_data": false },
  "consent_scope": "analytics",
  "region": "US-CA",
  "region_rule": "us-ca",
  "consent_model": "opt-out",
  "policy_revision": "2026-12",
  "gpc": false,
  "library": { "name": "@archwayai/cmp", "version": "1.0.0" }
}
```

| Field | Type | Meaning |
| --- | --- | --- |
| `schema` | `"archway.consent_record.v1"` | The body version. A breaking change gets a new value. |
| `request_id` | string (UUID v4) | Made in the browser for each record. Use it as the idempotency key. |
| `occurred_at` | string (ISO 8601, UTC) | Browser time of the decision. The server should also store its own receive time. |
| `shop` | string or null | The shop, as `config.shop` gives it (normally the myshopify domain). |
| `tenant` | string or null | The Archway tenant, as `config.tenant` gives it. |
| `client_id` | string or null | The value of the first-party `_archway_cid` cookie (the pixel's client id), or `null` if there is none. |
| `customer_id` | string or null | The signed-in customer, as `config.customerId` gives it. `null` for a guest. |
| `action` | `accept_all` \| `reject_all` \| `custom` \| `withdraw` \| `load` \| `gpc` | See the table above. |
| `source` | `banner` \| `api` \| `cookie` \| `default` | `banner`: the Archway banner. `api`: a `setTrackingConsent` call or a direct `cmp.save()` with `source: "api"`. `cookie`: a stored choice. `default`: no choice; the region rule's defaults apply (for example a `gpc` record before any choice). |
| `categories` | object of 4 booleans | What is allowed now, after the GPC cap. Keys use Shopify's names (`sale_of_data`). |
| `choice` | object of 4 booleans, or null | The visitor's own choice before the GPC cap. `null` when the visitor has not chosen. |
| `consent_scope` | `marketing` \| `analytics` \| `unknown` \| `denied` | The four-value scope from `consentScope()`: no answer is `unknown`; analytics off is `denied`; marketing off, GPC or a sale-of-data opt-out caps at `analytics`. |
| `region` | string or null | `CC` or `CC-SUB` (ISO 3166), from the header-provided region. `null` if the region is unknown. |
| `region_rule` | string | The rule that applied: `eea`, `uk`, `ch`, `ca`, `ca-qc`, `mx`, `us`, `us-ca`, `us-co`, `fallback`, or a shop override's id. |
| `consent_model` | `opt-in` \| `opt-out` | The rule's model. |
| `policy_revision` | string | The banner/policy revision the visitor answered (`config.policyRevision`). |
| `gpc` | boolean | Global Privacy Control was in force: seen now, or stored within 180 days. |
| `library` | object | The CMP package name and version. |

## Storage notes

- Append only. Never update or delete a row except under the retention schedule. The latest row per `(tenant, client_id)` is the current state.
- Do not store the visitor's IP address or user agent with the record unless the privacy policy says so.
- `request_id` is unique. A repeat `request_id` is a duplicate delivery, not a new decision.
