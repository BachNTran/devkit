#!/usr/bin/env bash
# Autopilot watchdog (WAY-22, WI-0074, SPEC §4.11): reads only the autopilot state file and prints one line
# "wake: <reasons> · <summary>" when the director should resume — the owner's answer arrived, an agent finished,
# or the run went stale — and nothing otherwise. No model, no tokens; one check per call (cron, systemd timer),
# or --every <minutes> to repeat until a check wakes, then exit (a background task in a session).
#   tools/watchdog.sh                  refresh the state (devkit autopilot state), then check once
#   tools/watchdog.sh --no-refresh     check the file as it is (something else keeps it fresh)
#   tools/watchdog.sh --every 30       check every 30 minutes; print the wake line and exit on the first reason
#   --state <file>   default <workspace>/.devkit/records/autopilot/state.json
# The refresh command is DEVKIT_AUTOPILOT_REFRESH, default the dev container. The last state seen is kept
# beside the state file (watchdog.seen.json), so each reason wakes once; the first check only records it.
set -euo pipefail
root="$(cd "$(dirname "$0")/../.." && pwd)"
state="$root/.devkit/records/autopilot/state.json"
refresh=1
every=0
while [ $# -gt 0 ]; do
  case "$1" in
    --no-refresh) refresh=0 ;;
    --state) state="${2:?--state needs a file}"; shift ;;
    --every) every="${2:?--every needs minutes}"; shift; [[ "$every" =~ ^[1-9][0-9]*$ ]] || { echo "--every: whole minutes" >&2; exit 2; } ;;
    *) echo "usage: watchdog.sh [--no-refresh] [--state <file>] [--every <minutes>]" >&2; exit 2 ;;
  esac
  shift
done
cmd="${DEVKIT_AUTOPILOT_REFRESH:-$(printf "%q/tools/dev.sh node engine/bin/devkit.mjs autopilot state --root %q" "$root" "$root")}"

# One check: exit 0 with the wake line printed, 1 when there is nothing to wake for, 2 on an error.
check() {
  if [ "$refresh" = 1 ]; then
    bash -c "$cmd" >/dev/null || { echo "watchdog: refresh failed ($cmd)" >&2; return 2; }
  fi
  [ -f "$state" ] || { echo "watchdog: no state file $state (run: devkit autopilot state)" >&2; return 2; }
  python3 -I - "$state" "$(dirname "$state")/watchdog.seen.json" <<'PY'
import json, os, sys
cur = json.load(open(sys.argv[1]))
try:
    seen = json.load(open(sys.argv[2]))
except FileNotFoundError:
    seen = None
why = []
if seen is not None:
    o, so = cur.get("owner") or {}, seen.get("owner") or {}
    if o.get("at", "") > so.get("at", ""):
        why.append(f"answer arrived ({o.get('what')})")
    old = {(a["id"], a["at"]) for a in seen.get("finished", [])}
    done = [a["id"] for a in cur.get("finished", []) if (a["id"], a["at"]) not in old]
    if done:
        why.append("agent finished (" + ", ".join(done) + ")")
if cur.get("status") == "stale" and (seen or {}).get("status") != "stale":
    why.append("run stale (" + ", ".join(cur.get("stale", [])) + " silent 15 min)")
tmp = sys.argv[2] + ".tmp"
with open(tmp, "w") as f:
    json.dump(cur, f)
os.replace(tmp, sys.argv[2])
if why:
    print("wake: " + "; ".join(why) + " · " + cur.get("summary", ""))
sys.exit(0 if why else 1)
PY
}

if [ "$every" = 0 ]; then
  check || { s=$?; [ "$s" = 1 ] && exit 0; exit "$s"; }
  exit 0
fi
while true; do
  if check; then exit 0; else s=$?; [ "$s" = 1 ] || exit "$s"; fi
  sleep $((every * 60))
done
