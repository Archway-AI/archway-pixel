# Security Policy

## Reporting a Vulnerability

Please report security or privacy issues privately rather than opening a public GitHub issue:

- **GitHub Private Vulnerability Reporting:** Use *Security → Advisories → Report a vulnerability* on `Archway-AI/archway-pixel`.
- **Email:** `security@archwayai.com`

We aim to acknowledge reports within 2 business days and share a remediation timeline once reproduced.

## Privacy & Security Invariants

- **No built-in third-party endpoints:** Neither `@archwayai/pixel` nor `@archwayai/cmp` ships built-in calls to third-party hosts (`shopify.com`, `shopifysvc.com`, ad networks, or geolocation APIs). Note that `collector` and `recordConsent` URLs are passed directly to `fetch` / `sendBeacon` without an origin restriction, so deployments should configure first-party endpoints on their own origin (and enforce origin allowlists via CSP `connect-src`).
- **Fail-closed consent gating:** No event leaves the browser until visitor consent is known; withdrawing analytics clears queued memory buffers and deletes browser-managed identifiers (`_archway_cid`, `_fbc`, `_fbp`, session state), except when `_archway_cid` is marked server-owned via `_archway_cid_server=1` (in which case server-side cleanup is required; see `packages/pixel/README.md`).
- **Strict bundle size budgets:** `pnpm size` fails CI if any published IIFE or ESM bundle exceeds its gzip budget.
