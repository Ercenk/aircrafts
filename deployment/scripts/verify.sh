#!/usr/bin/env bash
set -Eeuo pipefail
ENV_FILE="${KIOSK_ENV_FILE:-/etc/aircrafts/kiosk.env}"
[[ -r "$ENV_FILE" ]] && { set -a; source "$ENV_FILE"; set +a; } ||
  { echo "Cannot read $ENV_FILE" >&2; exit 1; }
PORT="${KIOSK_PORT:-8080}"
URL="http://127.0.0.1:${PORT}"
command -v curl >/dev/null || { echo "curl is required for verification" >&2; exit 1; }
curl --silent --show-error --fail "$URL/__kiosk__/healthz" >/dev/null
curl --silent --show-error --fail "$URL/" | grep -q '<html'
systemctl is-active --quiet aircrafts-kiosk-server.service
[[ -n "${WAYLAND_DISPLAY:-}" ]] || echo "WARN: run verify from the graphical Wayland session"
pgrep -af '[c]hromium' >/dev/null || echo "WARN: Chromium kiosk process is not running yet"
echo "OK: local server, index, and systemd service verified at $URL"
