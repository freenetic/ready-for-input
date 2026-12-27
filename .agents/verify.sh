#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

echo "==> Lint (eslint .)"
npm run lint

echo "==> Typecheck (tsc --noEmit)"
npm run typecheck

echo "==> Unit Tests (vitest run)"
npm run test

echo "==> Build (node scripts/build.mjs)"
npm run build

echo "==> E2E Tests (playwright test)"
npm run test:e2e

echo "All verification gates passed."
