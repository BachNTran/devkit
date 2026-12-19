#!/usr/bin/env bash
# The hub's editor (WI-0015, SPEC §5.3): VS Code in the browser (openvscode-server) on the whole workspace,
# on one private network interface only, like tools/web.sh:  http://<address>:4478
#   DEVKIT_ROOT=<workspace> tools/editor.sh     start (or restart) it
#   tools/editor.sh stop                        stop it
# Binds to the IPv4 address of DEVKIT_BIND_IF (default wt0), never to a public interface. The container gets the
# workspace tree and nothing else: no ~/.ssh, no git credentials, no docker socket. Its connection token
# and VS Code state live in the data dir outside the repo; restart web.sh afterwards so the hub links to it.
set -euo pipefail
port="${DEVKIT_EDITOR_PORT:-4478}"
iface="${DEVKIT_BIND_IF:-wt0}"
image="gitpod/openvscode-server:1.99.3"
docker rm -f devkit-editor >/dev/null 2>&1 || true
[ "${1:-}" = stop ] && { echo "stopped"; exit 0; }
root="${DEVKIT_ROOT:?set DEVKIT_ROOT to the workspace folder (the one with devkit.workspace.yaml)}"
root="$(cd "$root" && pwd)"
ip="$(ip -4 -o addr show "$iface" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 || true)"
[ -n "$ip" ] || { echo "error: interface $iface is missing or has no IPv4 address; bring it up or set DEVKIT_BIND_IF" >&2; exit 1; }
data="${DEVKIT_DATA:-$HOME/.local/share/devkit/$(basename "$root")}"
mkdir -p "$data/editor-home"
token="$data/editor-token"
[ -s "$token" ] || (umask 077; head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n' > "$token")
chmod 600 "$token"
# the image's own entrypoint starts openvscode-server with the arguments below
docker run -d --name devkit-editor --restart unless-stopped -u "$(id -u):$(id -g)" \
  -p "$ip:$port:3000" -v "$root:$root" -v "$data/editor-home:/editor-home" -v "$token:/run/editor-token:ro" \
  -e HOME=/editor-home -w "$root" "$image" \
  --host 0.0.0.0 --port 3000 --connection-token-file /run/editor-token --telemetry-level off >/dev/null
echo "http://$ip:$port  (opens from the hub; token in $token)"
