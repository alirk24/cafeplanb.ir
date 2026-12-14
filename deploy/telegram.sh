#!/usr/bin/env bash
# Sends one Telegram message using TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID from planb.env.
# Usage: telegram.sh "message text"
set -euo pipefail

ROOT="${PLANB_ROOT:-$HOME/planb}"
ENV_FILE="${PLANB_ENV_FILE:-$ROOT/planb.env}"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "telegram: missing $ENV_FILE" >&2
  exit 0
fi

# shellcheck disable=SC1090
set -a
# Only export the keys we need (avoid sourcing secrets into unrelated tools).
TOKEN="$(grep -E '^TELEGRAM_BOT_TOKEN=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
CHAT="$(grep -E '^TELEGRAM_CHAT_ID=' "$ENV_FILE" | head -1 | cut -d= -f2-)"
# Optional: a relay that forwards to api.telegram.org, for servers that cannot reach Telegram directly.
API_BASE="$(grep -E '^TELEGRAM_API_BASE=' "$ENV_FILE" | head -1 | cut -d= -f2- || true)"
API_BASE="${API_BASE:-https://api.telegram.org}"
# Optional: the topic inside a forum group that receives the messages (message_thread_id).
THREAD="$(grep -E '^TELEGRAM_THREAD_ID=' "$ENV_FILE" | head -1 | cut -d= -f2- || true)"
set +a

if [[ -z "${TOKEN:-}" || -z "${CHAT:-}" ]]; then
  echo "telegram: TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID not set; skip" >&2
  exit 0
fi

TEXT="${1:-}"
[[ -n "$TEXT" ]] || { echo "telegram: empty message" >&2; exit 0; }

curl -sS --max-time 15 \
  "${API_BASE%/}/bot${TOKEN}/sendMessage" \
  -d chat_id="$CHAT" \
  ${THREAD:+-d message_thread_id="$THREAD"} \
  --data-urlencode "text=$TEXT" \
  -d disable_web_page_preview=true \
  >/dev/null || echo "telegram: send failed" >&2
