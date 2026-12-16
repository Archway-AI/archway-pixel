---
name: pixel-config-ops
description: Validate, diff, compile, and safely promote Archway Pixel and CMP configuration as code.
allowed-tools:
  - pixel_config_schema
  - pixel_config_export
  - pixel_config_validate
  - pixel_config_diff
  - pixel_config_compile
  - pixel_permissions_audit
  - pixel_pack_verify
---

# Pixel and CMP Config-as-Code Operations

Use this workflow for Northwind Goods analytics and consent changes.

1. Run `pixel_config_validate` on `config.json` with the target overlay (`overlays/staging.json` or `overlays/production.json`).
2. Run `pixel_config_diff` against current live state to inspect the `plan_hash` and risk summary.
3. Run `pixel_config_compile` to preview compiled `@archwayai/pixel`, `@archwayai/cmp`, and `.archway-cmp` CSS outputs.
4. Run `pixel_pack_verify` to confirm manifest checksums, zero symlinks, zero raw secrets, and default-deny permissions.
5. Obtain explicit approval before invoking `pixel_config_apply` with `confirm: true` and the exact `plan_hash`.
