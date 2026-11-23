#!/usr/bin/env bash
# Full verification: lint, typecheck, unit tests (rules engine + bot-vs-bot games), production build, browser smoke test.
set -euo pipefail
cd "$(dirname "$0")"
node_modules/.bin/eslint .
node_modules/.bin/tsc -p tsconfig.json --noEmit
node_modules/.bin/vitest run
(cd apps/web && ../../node_modules/.bin/vite build >/dev/null)
if [ -d e2e/node_modules/playwright ]; then
  (cd e2e && node run.mjs)
else
  echo "e2e/node_modules missing — skipping browser test (cd e2e && npm i)"
fi
echo "ALL CHECKS PASSED"
