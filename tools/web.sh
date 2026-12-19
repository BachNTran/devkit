#!/usr/bin/env bash
# Host the live Dev Kit web on one private network interface only: http://<address>:4477
#   DEVKIT_ROOT=<workspace> tools/web.sh        build the live viewer and (re)start the server
#   tools/web.sh stop                           stop it
# Binds to the IPv4 address of DEVKIT_BIND_IF (default wt0, a VPN interface), never to the public interfaces.
set -euo pipefail
kit="$(cd "$(dirname "$0")/.." && pwd)"
port="${DEVKIT_PORT:-4477}"
iface="${DEVKIT_BIND_IF:-wt0}"
docker rm -f devkit-web >/dev/null 2>&1 || true
[ "${1:-}" = stop ] && { echo "stopped"; exit 0; }
root="${DEVKIT_ROOT:?set DEVKIT_ROOT to the workspace folder (the one with devkit.workspace.yaml)}"
root="$(cd "$root" && pwd)"
ip="$(ip -4 -o addr show "$iface" 2>/dev/null | awk '{print $4}' | cut -d/ -f1 || true)"
[ -n "$ip" ] || { echo "error: interface $iface is missing or has no IPv4 address; bring it up or set DEVKIT_BIND_IF" >&2; exit 1; }
data="${DEVKIT_DATA:-$HOME/.local/share/devkit/$(basename "$root")}"   # review marks live here, outside the repo
mkdir -p "$data"
# the names the hub answers to (DNS rebinding guard): the bind address and this machine's name;
# set DEVKIT_HOSTS=name1,name2 to add the names your private network gives it
hosts="$ip,$(hostname)${DEVKIT_HOSTS:+,$DEVKIT_HOSTS}"
# link "Open in editor" to tools/editor.sh when it has been set up (its token sits in the data dir)
editor=()
[ -s "$data/editor-token" ] && editor=(--editor-url "http://$ip:${DEVKIT_EDITOR_PORT:-4478}" --editor-token-file "$data/editor-token")
"$kit/tools/dev.sh" bash -c 'cd viewer && VITE_DEVKIT_LIVE=1 npx vite build' >/dev/null
docker run -d --name devkit-web --restart unless-stopped -u "$(id -u):$(id -g)" -e HOME=/tmp \
  -p "$ip:$port:$port" -v "$kit:$kit" -v "$root:$root" -v "$data:$data" -e DEVKIT_DATA="$data" -w "$root" devkit-dev \
  node "$kit/engine/bin/devkit.mjs" serve --host 0.0.0.0 --port "$port" --viewer "$kit/viewer/dist-live" --root . --allow-host "$hosts" "${editor[@]}" >/dev/null
echo "http://$ip:$port"
