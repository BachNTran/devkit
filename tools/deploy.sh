#!/usr/bin/env bash
# Deploy the committed viewer to the live hub (WAY-20): builds viewer into dist-stable only when the viewer
# and the contract have no uncommitted changes, so work in progress never goes live. The running server serves
# dist-stable; no restart. Prints the commit deployed.
#   tools/deploy.sh
set -euo pipefail
kit="$(cd "$(dirname "$0")/.." && pwd)"; cd "$kit"
if ! git diff --quiet HEAD -- viewer contract || [ -n "$(git ls-files --others --exclude-standard viewer/src contract)" ]; then
  echo "error: viewer or contract has uncommitted changes; commit first (WAY-20)" >&2; exit 1
fi
"$kit/tools/dev.sh" bash -c 'cd viewer && VITE_DEVKIT_LIVE=1 npx vite build --outDir dist-stable --emptyOutDir' >/dev/null
echo "deployed $(git rev-parse --short HEAD) to viewer/dist-stable"
