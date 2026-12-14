#!/usr/bin/env bash
# Nightly backup of Plan B's data, run by planb-backup.timer as the `planb` user.
#
# The live store (data/pglite) is copied, then the copy is opened with the app's own db.js and written out as
# JSON. Opening the copy is the proof that the backup can be restored: a copy taken in the middle of a save that
# does not open is retried, and a backup that never opens fails the unit (and tries to say so on Telegram).
#
# Keeps, in ~/planb/backups/: the last KEEP_DAYS of state-<stamp>.json (the data) and data-<stamp>.tgz (the raw
# store), and media/, a mirror of the chat photos and videos. The live data and the running service are never
# touched.
set -euo pipefail

ROOT="${PLANB_ROOT:-$HOME/planb}"
DEST="$ROOT/backups"
KEEP_DAYS=7
ATTEMPTS=3
NODE="$ROOT/runtime/node/bin/node"
export LD_LIBRARY_PATH="$ROOT/runtime/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
NOTIFY="$ROOT/current/deploy/telegram.sh"

notify() { [[ -f "$NOTIFY" ]] && bash "$NOTIFY" "$1" || true; }

mkdir -p "$DEST"
chmod 700 "$DEST"
# One backup at a time.
exec 9>"$DEST/.lock"
flock -n 9 || { echo "Another backup is running" >&2; exit 0; }

STAMP="$(date -u +%Y%m%d-%H%M%S)"
WORK="$(mktemp -d "$DEST/.work-XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

# Reads a copy of the store with the app's db.js and writes its whole state as JSON (argv: db.js, output file).
cat >"$WORK/dump.mjs" <<'JS'
import fs from 'fs'
const { initDb, loadDb, closeDb } = await import(process.argv[2])
await initDb([])
const db = loadDb()
if (!Array.isArray(db.users) || !Array.isArray(db.menu)) throw new Error('state has no users/menu')
fs.writeFileSync(process.argv[3], JSON.stringify(db))
await closeDb()
console.log(`users=${db.users.length} orders=${db.orders.length} conversations=${db.conversations.length}`)
process.exit(0)
JS

ok=""
for attempt in $(seq "$ATTEMPTS"); do
  rm -rf "$WORK/data"
  mkdir -p "$WORK/data"
  cp -a "$ROOT/data/pglite" "$WORK/data/pglite"
  if summary="$(cd "$WORK" && PLANB_DATA_DIR="$WORK/data" "$NODE" "$WORK/dump.mjs" "$ROOT/current/server/db.js" "$WORK/state.json" 2>&1)"; then
    ok=1
    break
  fi
  echo "Attempt $attempt: the copy did not open: $summary" >&2
  sleep 20
done

if [[ -z "$ok" ]]; then
  notify "❌ Plan B backup FAILED
host: $(hostname)
time: $STAMP"
  exit 1
fi

# The raw store as it was copied (before the dump opened it), plus the JSON state.
tar -C "$ROOT" -czf "$WORK/data.tgz" data/pglite
install -m 600 "$WORK/state.json" "$DEST/state-$STAMP.json"
install -m 600 "$WORK/data.tgz" "$DEST/data-$STAMP.tgz"

find "$DEST" -maxdepth 1 -type f \( -name 'state-*.json' -o -name 'data-*.tgz' \) -mtime +"$((KEEP_DAYS - 1))" -delete

# Chat photos and videos (data/media): one mirror, updated each night, rather than a copy in every tarball (they
# only grow). A file removed from the live folder since the last run is moved aside to media-removed/<stamp> and
# kept KEEP_DAYS, like the rest.
if [[ -d "$ROOT/data/media" ]]; then
  mkdir -p "$DEST/media" "$DEST/media-removed"
  rsync -a --delete --backup --backup-dir="$DEST/media-removed/$STAMP" "$ROOT/data/media/" "$DEST/media/"
  find "$DEST/media-removed" -mindepth 1 -maxdepth 1 -type d -mtime +"$((KEEP_DAYS - 1))" -exec rm -rf {} +
fi
echo "Backup $STAMP: $summary; $(du -sh "$DEST" | cut -f1) in $DEST"
