# Shared by deploy.sh and rollback.sh (sourced, never run on its own).
#
# Expects ROOT (normally ~/planb) to be set by the caller.

TELEGRAM_NOTIFY="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/telegram.sh"

export PATH="$ROOT/runtime/node/bin:$PATH"
export LD_LIBRARY_PATH="$ROOT/runtime/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"
# The service belongs to this user's own systemd; these let `systemctl --user` find it from a non-login shell.
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

notify() {
  # Never fail a deploy or a rollback because Telegram is down.
  bash "$TELEGRAM_NOTIFY" "$1" || true
}

# One value from planb.env, with surrounding quotes removed the way systemd's EnvironmentFile removes them.
env_value() {
  local line value
  line="$(grep -E "^$1=" "$ROOT/planb.env" | tail -n 1 || true)"
  value="${line#*=}"
  if [[ ${#value} -ge 2 && ( ( "$value" == \"*\" ) || ( "$value" == \'*\' ) ) ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf '%s' "$value"
}

# Exports every planb.env entry into the current shell, literally (no shell expansion of $ or backticks).
export_env_file() {
  local line key
  while IFS= read -r line || [[ -n "$line" ]]; do
    [[ -z "$line" || "$line" == \#* ]] && continue
    key="${line%%=*}"
    [[ "$key" =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    export "$key=$(env_value "$key")"
  done <"$ROOT/planb.env"
}

http_code() {
  curl -s -o /dev/null -m 3 -w '%{http_code}' "http://127.0.0.1:$1$2" || true
}

# The app on port $1 is up when its health check answers within $2 seconds; then the API and the web app must
# answer too. $3, if given, is a pid that must stay alive meanwhile (a crashed start stops the wait at once).
healthy() {
  local port="$1" seconds="$2" pid="${3:-}"
  for _ in $(seq "$seconds"); do
    if [[ -n "$pid" ]] && ! kill -0 "$pid" 2>/dev/null; then
      echo "!! The process on port $port exited during start" >&2
      return 1
    fi
    if [[ "$(http_code "$port" /api/health)" == 200 ]]; then
      local path code
      for path in /api/menu /; do
        code="$(http_code "$port" "$path")"
        [[ "$code" == 200 ]] || { echo "!! $path answered $code on port $port" >&2; return 1; }
      done
      return 0
    fi
    sleep 1
  done
  echo "!! Port $port did not answer /api/health within ${seconds}s" >&2
  return 1
}

# Points `current` at release $1 (atomically) and restarts the service on it.
switch_to() {
  ln -sfn "$1" "$ROOT/current.next"
  mv -T "$ROOT/current.next" "$ROOT/current"
  systemctl --user restart planb.service
}
