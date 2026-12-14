#!/usr/bin/env bash
# Puts an earlier release back live, by hand, as the `planb` user on the server:
#
#   ~/planb/current/deploy/rollback.sh              # the release deployed before the live one
#   ~/planb/current/deploy/rollback.sh <release>    # a named one from ~/planb/releases
#
# The data is not rolled back: an older release opens today's database. A release whose data change cannot be
# read by older code needs a restore from data backups instead.
set -euo pipefail

ROOT="$HOME/planb"
HEALTH_SECONDS=40

# shellcheck source=deploy/common.sh
source "$(cd "$(dirname "$0")" && pwd)/common.sh"

PORT="$(env_value PORT)"
[[ -n "$PORT" ]] || { echo "PORT is missing from $ROOT/planb.env" >&2; exit 1; }
LIVE="$(readlink "$ROOT/current" 2>/dev/null || true)"
[[ -n "$LIVE" ]] || { echo "Nothing is live ($ROOT/current is not a link)" >&2; exit 1; }

if [[ $# -ge 1 ]]; then
  [[ "$1" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Release name may only hold letters, digits, dot, dash, underscore" >&2; exit 1; }
  TARGET="$ROOT/releases/$1"
else
  # Release names start with their UTC build time, so name order is deploy order.
  TARGET="$(find "$ROOT/releases" -mindepth 1 -maxdepth 1 -type d | sort | grep -B1 -Fx "$LIVE" | head -n 1 || true)"
  [[ "$TARGET" != "$LIVE" ]] || TARGET=""
fi
[[ -n "$TARGET" && -d "$TARGET" ]] || { echo "No release to roll back to (live: $(basename "$LIVE"))" >&2; ls -1 "$ROOT/releases" >&2; exit 1; }
[[ "$TARGET" != "$LIVE" ]] || { echo "$(basename "$TARGET") is already live" >&2; exit 1; }

echo "== Rolling back: $(basename "$LIVE") → $(basename "$TARGET")"
switch_to "$TARGET"
if healthy "$PORT" "$HEALTH_SECONDS"; then
  echo "== Live: $(basename "$TARGET")"
  notify "↩️ Social Club rolled back
live: $(basename "$TARGET")
was: $(basename "$LIVE")
host: $(hostname)"
else
  echo "!! $(basename "$TARGET") does not answer; putting $(basename "$LIVE") back" >&2
  journalctl --user -u planb.service -n 30 --no-pager >&2 || true
  switch_to "$LIVE"
  healthy "$PORT" "$HEALTH_SECONDS" || echo "!! $(basename "$LIVE") does not answer either" >&2
  notify "❌ Social Club rollback FAILED
target: $(basename "$TARGET")
live again: $(basename "$LIVE")
host: $(hostname)"
  exit 1
fi
