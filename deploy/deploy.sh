#!/usr/bin/env bash
# Puts one version of Plan B live on the server. Run by .github/workflows/deploy.yml on the server's own
# GitHub Actions runner after every push to main, as the `planb` user:
#
#   deploy/deploy.sh <source folder> <release name>
#
# Layout under ~/planb (everything lives in this user's home; nothing system-wide is touched):
#   releases/<name>/   one built copy of the app per deploy; the last three are kept
#   current            symlink to the live release (the service's working directory)
#   data/              the database, outside the releases so a deploy never replaces it
#   preview/           only during a deploy: the new release's trial copy of the data (deleted afterwards)
#   planb.env          PORT, ADMIN_PASSWORD, PLANB_DATA_DIR (not in the repository)
#   runtime/           Node and its libatomic
#
# Blue-green, within what the app allows. The app keeps the whole database in memory and writes it back as one
# snapshot, so two servers on one database overwrite each other (that is how it was lost on 2026-11-19, and why
# the server takes a lock). The new release (green) therefore never shares the live data with the live one
# (blue). Instead:
#
#   1. Build   the release; a build that fails changes nothing.
#   2. Preview green runs on PREVIEW_PORT against a fresh copy of the live data, while blue keeps serving.
#              It must start (including any change it makes to the data's shape), answer health, menu and the
#              web app, and then stop cleanly. If it does not, the deploy stops here and blue was never touched.
#   3. Switch  `current` moves to green and the service restarts on it (blue closes its database cleanly on
#              SIGTERM first; the site is unreachable for those few seconds). Green must answer within
#              HEALTH_SECONDS, or blue's release is put back and the deploy fails.
#
# blue's release stays in releases/ for deploy/rollback.sh.
#
# Optional Telegram alerts (TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID in planb.env): success / failure / rollback.
set -euo pipefail

SOURCE="${1:?Usage: deploy.sh <source folder> <release name>}"
RELEASE_NAME="${2:?Release name required}"
ROOT="$HOME/planb"
RELEASE="$ROOT/releases/$RELEASE_NAME"
KEEP_RELEASES=3
HEALTH_SECONDS=40
PREVIEW_PORT=8788
PREVIEW_DIR="$ROOT/preview"
# The app closes its database on SIGTERM; the service allows it 30 seconds, and so does the preview.
PREVIEW_STOP_SECONDS=30

# shellcheck source=deploy/common.sh
source "$(cd "$(dirname "$0")" && pwd)/common.sh"

[[ "$RELEASE_NAME" =~ ^[A-Za-z0-9._-]+$ ]] || { echo "Release name may only hold letters, digits, dot, dash, underscore" >&2; exit 1; }
[[ -f "$SOURCE/server/index.js" && -f "$SOURCE/web/package.json" ]] || { echo "$SOURCE is not a Plan B checkout" >&2; exit 1; }
PORT="$(env_value PORT)"
[[ -n "$PORT" ]] || { echo "PORT is missing from $ROOT/planb.env" >&2; exit 1; }
[[ "$PORT" != "$PREVIEW_PORT" ]] || { echo "PORT and PREVIEW_PORT are both $PORT" >&2; exit 1; }
LIVE_DATA="$(env_value PLANB_DATA_DIR)"
LIVE_DATA="${LIVE_DATA:-$ROOT/current/data}"

echo "== Building release $RELEASE_NAME"
rm -rf "$RELEASE"
mkdir -p "$RELEASE"
# The source without what is never part of a release: git's own files, installed packages, any local data.
tar -C "$SOURCE" --exclude=.git --exclude=node_modules --exclude=data --exclude=web/dist -cf - . | tar -C "$RELEASE" -xf -
cd "$RELEASE"
npm ci --omit=dev --ignore-scripts --no-audit --no-fund
(cd web && npm ci --no-audit --no-fund && npm run build)
# Only the built site is needed at run time; the build tools are a few hundred megabytes per release.
rm -rf web/node_modules
for file in server/*.js; do node --check "$file"; done
[[ -f web/dist/index.html ]] || { echo "The web build produced no index.html" >&2; exit 1; }

# ---------------------------------------------------------------------------------------------------------------
# Preview: green on its own port and its own copy of the data. The copy holds members' data, so it is deleted
# however this script ends.
PREVIEW_PID=""
end_preview() {
  if [[ -n "$PREVIEW_PID" ]] && kill -0 "$PREVIEW_PID" 2>/dev/null; then
    kill -KILL "$PREVIEW_PID" 2>/dev/null || true
  fi
  rm -rf "$PREVIEW_DIR"
}
trap end_preview EXIT

preview_failed() {
  echo "!! Preview of $RELEASE_NAME failed: $1 (the live release was not touched)" >&2
  if [[ -f "$PREVIEW_DIR/server.log" ]]; then
    echo "-- preview log --" >&2
    tail -n 40 "$PREVIEW_DIR/server.log" >&2 || true
  fi
  notify "❌ Social Club deploy FAILED in preview
release: $RELEASE_NAME
reason: $1
live release untouched: $(basename "$(readlink "$ROOT/current" 2>/dev/null || echo none)")
host: $(hostname)"
  exit 1
}

echo "== Preview: $RELEASE_NAME on port $PREVIEW_PORT with a copy of the live data"
rm -rf "$PREVIEW_DIR"
mkdir -p "$PREVIEW_DIR/data"
chmod 700 "$PREVIEW_DIR"
[[ "$(http_code "$PREVIEW_PORT" /)" == 000 ]] || preview_failed "something already answers on port $PREVIEW_PORT"
# Everything except the live server's lock record. Copied while blue runs, the store may be mid-write; the app
# then recovers it or rebuilds it the same way it would after a power cut, which is a fair trial too. Chat photos
# and videos (media/) are left out: the trial never shows them, and copying them would make every deploy slower.
rsync -a --exclude=server.lock --exclude=/media "$LIVE_DATA/" "$PREVIEW_DIR/data/"
(
  export_env_file
  export PORT="$PREVIEW_PORT" PLANB_DATA_DIR="$PREVIEW_DIR/data"
  cd "$RELEASE"
  exec node server/index.js
) >"$PREVIEW_DIR/server.log" 2>&1 &
PREVIEW_PID=$!

healthy "$PREVIEW_PORT" "$HEALTH_SECONDS" "$PREVIEW_PID" || preview_failed "it did not answer"

# A clean stop matters as much as a clean start: a store left mid-write would not open again.
kill -TERM "$PREVIEW_PID"
for _ in $(seq "$PREVIEW_STOP_SECONDS"); do
  kill -0 "$PREVIEW_PID" 2>/dev/null || break
  sleep 1
done
kill -0 "$PREVIEW_PID" 2>/dev/null && preview_failed "it did not stop within ${PREVIEW_STOP_SECONDS}s of SIGTERM"
PREVIEW_STATUS=0
wait "$PREVIEW_PID" || PREVIEW_STATUS=$?
PREVIEW_PID=""
[[ "$PREVIEW_STATUS" == 0 ]] || preview_failed "it exited with status $PREVIEW_STATUS on SIGTERM"
grep -q 'Postgres closed cleanly' "$PREVIEW_DIR/server.log" || preview_failed "it did not report closing its database cleanly"
echo "== Preview passed: started, answered, stopped cleanly"
end_preview

# ---------------------------------------------------------------------------------------------------------------
# Switch: blue stops, green starts on the live data.
PREVIOUS="$(readlink "$ROOT/current" 2>/dev/null || true)"
echo "== Switching to $RELEASE_NAME (was: ${PREVIOUS:-nothing})"
switch_to "$RELEASE"
if healthy "$PORT" "$HEALTH_SECONDS"; then
  echo "== Live: $RELEASE_NAME answers on port $PORT"
  notify "✅ Social Club deploy OK
release: $RELEASE_NAME
port: $PORT
was: ${PREVIOUS:-none}
host: $(hostname)"
else
  echo "!! $RELEASE_NAME did not answer on the live data within ${HEALTH_SECONDS}s" >&2
  journalctl --user -u planb.service -n 30 --no-pager >&2 || true
  ROLLED=""
  if [[ -n "$PREVIOUS" && -d "$PREVIOUS" ]]; then
    switch_to "$PREVIOUS"
    if healthy "$PORT" "$HEALTH_SECONDS"; then
      echo "== Rolled back to $PREVIOUS" >&2
      ROLLED="rollback: ok → $(basename "$PREVIOUS")"
    else
      echo "!! The previous release does not answer either" >&2
      ROLLED="rollback: previous also down"
    fi
  else
    ROLLED="rollback: no previous release"
  fi
  notify "❌ Social Club deploy FAILED
release: $RELEASE_NAME
port: $PORT
$ROLLED
host: $(hostname)"
  exit 1
fi

# Old releases go, newest first kept; the live one is never removed.
cd "$ROOT/releases"
ls -1t | tail -n +"$((KEEP_RELEASES + 1))" | while read -r old; do
  [[ "$ROOT/releases/$old" == "$(readlink "$ROOT/current")" ]] || rm -rf "${ROOT:?}/releases/$old"
done
