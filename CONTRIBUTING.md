# Contributing to archway-pixel

Thank you for contributing to `@archwayai/pixel` and `@archwayai/cmp`.

## Requirements

- Node.js `>=24.0.0` (Node 24 LTS recommended; CI verifies Node 24 and 26)
- pnpm `>=10.0.0`

## Local Workflow

```bash
pnpm install --frozen-lockfile
pnpm exec playwright install chromium # once before e2e
pnpm check
```

`pnpm check` runs `typecheck`, `lint`, `test` (`vitest` + `node:test`), `build`, `size` (strict gzip budgets), `pack:check` (`npm pack --dry-run`), and `e2e` (Playwright).

## Licensing & Privacy Invariants

All contributions are licensed under the [Apache License 2.0](./LICENSE). Runtime dependencies must remain Apache-2.0 compatible.

1. **Zero third-party network calls:** Never load external scripts or contact third-party hosts from either package.
2. **Consent-first:** Events must stay buffered in memory while consent is unknown and discard immediately on denial or withdrawal.
3. **Bundle discipline:** Any bundle size change above the budgets in `scripts/size-budget.mjs` must be explicitly justified and reviewed.
