# Config-as-Code and Agent Pack Guide

`archway-pixel` ships declarative configuration as code (`archway.pixel.config.v1`) and a verified starter Agent Pack (`agent-pack/`) via `@archwayai/pixel-config` (`packages/config`). Browser bundles (`@archwayai/pixel` and `@archwayai/cmp`) stay untouched and remain within their strict gzip size budgets.

## Quick Start

```sh
# Build the workspace (includes @archwayai/pixel-config CLI + JSON Schema)
pnpm build

# Verify the committed starter Agent Pack
pnpm pack:verify

# Scaffold a brand-owned Agent Pack into a separate directory
node packages/config/dist/cli-main.js init ./my-brand-pixel-pack --brand "Northwind Goods"

# Validate base config with staging overlay
node packages/config/dist/cli-main.js config validate agent-pack/config.json --overlay agent-pack/overlays/staging.json

# Check drift against a live state file (exit 0 clean, exit 2 drift detected)
node packages/config/dist/cli-main.js config drift agent-pack/config.json --current ./state.json

# Preview dry-run apply (default, zero writes)
node packages/config/dist/cli-main.js config apply agent-pack/config.json --current ./state.json

# Commit with matching plan_hash from diff/drift
node packages/config/dist/cli-main.js config apply agent-pack/config.json --current ./state.json --confirm --plan-hash sha256:<hash>

# Compile runtime Pixel/CMP config JSON or .archway-cmp CSS variables
node packages/config/dist/cli-main.js config compile agent-pack/config.json --format css
```

## Format Split

| Layer | Files | Guarantees |
| --- | --- | --- |
| Declarative state | `config.json`, `overlays/staging.json`, `overlays/production.json` | Canonical key order, SHA-256 `content_sha256`, zero raw secrets (`$secretRef` only), schema and semantic validation |
| Wiring and security | `mcp.json`, `permissions.json`, `archway.manifest.json` | Default-deny tool allowlist, zero wildcards, approval-gated `pixel_config_apply` (`require_confirm` and `require_plan_hash`), SHA-256 file integrity, zero symlinks |
| Agent skills and brand copy | `AGENTS.md`, `skills/pixel-config-ops/SKILL.md`, `templates/consent-banner-copy.md` | Progressive-disclosure Markdown with YAML frontmatter |
| Verification fixtures | `evals/config-pack-evals.json` | Executed directly by `pack verify` to prove raw-secret rejection and high-risk `policyRevision` diff classification |

## Offline Shopify Privacy and Web Pixel Import

Convert an existing Shopify Customer Privacy / Web Pixel JSON export into a validated `archway.pixel.config.v1` file offline:

```sh
node packages/config/dist/cli-main.js config import shopify ./shopify-export.json --out ./imported-config.json
```

Raw tokens are automatically replaced with `{ "$secretRef": "env:..." }` with explicit warnings, unknown legacy keys are listed under `unmapped_fields`, and invalid outputs fail closed without writing `--out`.

## HTTP API and MCP Parity

`@archwayai/pixel-config/http` exposes the uniform Estate HTTP endpoints (`GET /v1/config/schema.json`, `GET /v1/config/export`, `POST /v1/config/validate`, `POST /v1/config/diff`, `POST /v1/config/apply`, `GET /mcp/manifest`), synchronized with `archway-pixel mcp` stdio JSON-RPC 2.0 over one shared tool registry (`PIXEL_MCP_TOOLS`).
