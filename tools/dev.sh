#!/usr/bin/env bash
# Run a command inside the Dev Kit dev container, as the calling user, from the dev kit's root.
# The dev kit is mounted at its own path; DEVKIT_ROOT (a workspace that uses this dev kit) is mounted too.
#   tools/dev.sh npm --prefix engine test
#   tools/dev.sh node engine/bin/devkit.mjs validate --root engine/test/fixtures/mini
set -euo pipefail
kit="$(cd "$(dirname "$0")/.." && pwd)"
mounts=(-v "$kit:$kit")
[ -n "${DEVKIT_ROOT:-}" ] && mounts+=(-v "$DEVKIT_ROOT:$DEVKIT_ROOT")
docker image inspect devkit-dev >/dev/null 2>&1 || docker build -q -t devkit-dev "$kit/tools" >/dev/null
exec docker run --rm ${DEV_DOCKER_ARGS:-} -u "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/.npm \
  "${mounts[@]}" -w "$kit" devkit-dev "$@"
