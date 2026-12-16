# Northwind Goods Pixel and CMP Agent Pack

This directory versions declarative `@archwayai/pixel` and `@archwayai/cmp` configuration alongside portable agent instructions and default-deny permissions.

## Operating Rules

- Treat `config.json` and `overlays/*.json` as the source of truth for Pixel and CMP settings.
- Never embed raw API keys, tokens, or credentials; use `{ "$secretRef": "env:..." }` or `{ "$secretRef": "custody:..." }`.
- Run `archway-pixel config validate config.json` and `archway-pixel pack verify .` before every pull request.
- Always preview changes with `archway-pixel config diff` or dry-run `apply` before passing `--confirm --plan-hash`.
- Treat `cmp.policyRevision` bumps and `opt-in` to `opt-out` overrides as high-risk changes requiring explicit human approval.
