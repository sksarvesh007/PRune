# Contributing to PRune

Thank you for helping improve **PRune**!

## Prerequisites

- Node.js `>= 20`
- `pnpm` (`>= 9`)

## Local Setup

```bash
pnpm install
pnpm exec playwright install chromium firefox
pnpm verify
```

## Making Changes

1. Create a feature branch from `main`.
2. Keep TypeScript strictness intact (`pnpm typecheck`) and ensure ESLint passes (`pnpm lint`).
3. Add or update unit/integration tests in `tests/unit/` or `tests/integration/` and E2E tests in `tests/e2e/` for behavior changes.
4. Verify the Firefox manifest passes `pnpm lint:firefox`.
5. Run `pnpm verify` before opening a Pull Request.

## Versioning

Use `pnpm version:sync <semver>` to update `package.json` and `manifests/manifest.base.json` together, and add an entry to `CHANGELOG.md`.
