#!/usr/bin/env bash
set -Eeuo pipefail

APP_ROOT="${KIOSK_APP_ROOT:-/opt/aircrafts}"
HOST="${KIOSK_HOST:-0.0.0.0}"
PORT="${KIOSK_PORT:-8080}"
SERVER="${APP_ROOT}/bin/kiosk_server.py"
DIST="${APP_ROOT}/current"

if [[ "$HOST" == "127.0.0.1" || "$HOST" == "localhost" ]]; then
  HOST="0.0.0.0"
fi

[[ -x "$SERVER" || -f "$SERVER" ]] || { echo "missing server: $SERVER" >&2; exit 1; }
[[ -d "$DIST" ]] || { echo "missing release: $DIST" >&2; exit 1; }
exec python3 "$SERVER" --root "$DIST" --host "$HOST" --port "$PORT" \
  --api-base-url "${KIOSK_API_BASE_URL:-}"
