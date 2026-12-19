#!/usr/bin/env bash
# One check for the dev kit (WI-0040): types, import boundaries, contract, fixture, validation of the engine's
# mini workspace, viewer types, engine tests. Runs in the dev container; prints each step.
#   tools/check.sh            every check except the viewer's browser check
#   tools/check.sh --viewer   adds the viewer's tests, builds and browser check
set -euo pipefail
kit="$(cd "$(dirname "$0")/.." && pwd)"
viewer=0
case "${1:-}" in --viewer) viewer=1 ;; "") ;; *) echo "usage: check.sh [--viewer]" >&2; exit 2 ;; esac
exec "$kit/tools/dev.sh" env VIEWER="$viewer" bash -c '
  set -euo pipefail
  step() { printf "\n== %s\n" "$1"; }
  step "engine types";        npm --prefix engine run --silent typecheck
  step "import boundaries";   node engine/scripts/check-boundaries.mjs
  step "contract";            node contract/gen.mjs --check
  step "viewer fixture";      node engine/scripts/viewer-fixture.mjs --check
  step "fixture validate";    node engine/bin/devkit.mjs validate --root engine/test/fixtures/mini | tail -n 1
  step "viewer types";        (cd viewer && npx tsc -p tsconfig.json)
  step "engine tests";        npm --prefix engine test --silent 2>&1 | tail -n 5
  if [ "$VIEWER" = 1 ]; then step "viewer browser check"; (cd viewer && npm run --silent check | tail -n 3); fi
  printf "\nall checks passed\n"
'
