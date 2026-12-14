#!/usr/bin/env bash
# Local watchdog: if Plan B does not answer, ping Telegram once (with cooldown).
# Intended for: systemd --user timer every few minutes, as user `planb`.
set -euo pipefail

ROOT="${PLANB_ROOT:-$HOME/planb}"
ENV_FILE="$ROOT/planb.env"
STATE_DIR="${XDG_STATE_HOME:-$HOME/.local/state}/planb"
STATE_FILE="$STATE_DIR/health-watch.state"
COOLDOWN_SECONDS=900
NOTIFY="$ROOT/current/deploy/telegram.sh"
# Prefer the live release helper; fall back to this checkout if present.
if [[ ! -x "$NOTIFY" ]]; then
  NOTIFY="$(cd "$(dirname "$0")" && pwd)/telegram.sh"
fi

PORT="$(grep -E '^PORT=' "$ENV_FILE" | cut -d= -f2)"
[[ -n "$PORT" ]] || exit 0

mkdir -p "$STATE_DIR"
NOW="$(date +%s)"
LAST=0
[[ -f "$STATE_FILE" ]] && LAST="$(cat "$STATE_FILE" 2>/dev/null || echo 0)"

CODE="$(curl -s -o /dev/null -m 5 -w '%{http_code}' "http://127.0.0.1:$PORT/api/health" || true)"
ACTIVE="$(systemctl --user is-active planb.service 2>/dev/null || echo unknown)"

if [[ "$CODE" == "200" ]]; then
  # Clear failure marker when healthy again (optional recovery notice once).
  if [[ -f "$STATE_FILE" ]]; then
    rm -f "$STATE_FILE"
    bash "$NOTIFY" "✅ Social Club is back up
service: $ACTIVE
health: $CODE
host: $(hostname)"
  fi
  exit 0
fi

# Down — notify at most once per cooldown.
if (( NOW - LAST < COOLDOWN_SECONDS )); then
  exit 0
fi
echo "$NOW" >"$STATE_FILE"
bash "$NOTIFY" "🚨 Social Club is not responding
service: $ACTIVE
health: ${CODE:-timeout}
host: $(hostname)
time: $(date -u +%Y-%m-%dT%H:%M:%SZ)"
