# @archwayai/pixel-config

Declarative Config-as-Code (`archway.pixel.config.v1`), runtime compiler, HTTP config handler, zero-dependency CLI, stdio MCP server, and Agent Pack verifier for `@archwayai/pixel` and `@archwayai/cmp`.

## Surfaces

1. **Canonical JSON Schema (`archway.pixel.config.v1`)**: deterministic key ordering, SHA-256 `content_sha256`, environment overlays, strict `$secretRef` locators (zero raw secrets), ISO 4217 currency checks, region override validation, CSS injection checks, and resource-level diffing with `plan_hash` and risk classification.
2. **Runtime Compiler**: compiles validated config JSON into `@archwayai/pixel` (`PixelConfig` / `ShopifyConfig`), `@archwayai/cmp` (`InitConfig`), Hydrogen bus options, and `.archway-cmp` CSS variables.
3. **HTTP API + MCP Manifest (`@archwayai/pixel-config/http`)**: mounts `GET /v1/config/schema.json`, `GET /v1/config/export` (`ETag`), `POST /v1/config/validate`, `POST /v1/config/diff`, `POST /v1/config/apply` (dry-run default, optimistic `expected_revision` / `plan_hash` fencing, `Idempotency-Key` replay), and `GET /mcp/manifest`.
4. **CLI and Stdio MCP Server (`archway-pixel`)**:
   - `archway-pixel init <dir> [--brand <name>] [--force]`
   - `archway-pixel pack verify <dir>`
   - `archway-pixel permissions audit <dir>`
   - `archway-pixel config schema|export|validate|diff|drift|apply|compile`
   - `archway-pixel config import shopify <export.json> [--out <config.json>]`
   - `archway-pixel mcp`

See [docs/config-as-code-and-agent-pack.md](../../docs/config-as-code-and-agent-pack.md) for the complete reference.
