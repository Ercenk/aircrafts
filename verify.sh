#!/usr/bin/env bash
set -Eeuo pipefail
ENV_FILE="${KIOSK_ENV_FILE:-/etc/aircrafts/kiosk.env}"
[[ -r "$ENV_FILE" ]] || { echo "Cannot read $ENV_FILE" >&2; exit 1; }
set -a
source "$ENV_FILE"
set +a
PORT="${KIOSK_PORT:-8080}"
URL="http://127.0.0.1:${PORT}"
command -v curl >/dev/null || { echo "curl is required for verification" >&2; exit 1; }
curl --silent --show-error --fail --max-time 3 --retry 4 --retry-connrefused "$URL/__kiosk__/healthz" >/dev/null ||
  { echo "Kiosk health check failed at $URL" >&2; exit 1; }
curl --silent --show-error --fail --max-time 3 "$URL/" | grep '<html' >/dev/null ||
  { echo "Kiosk did not serve an HTML index at $URL" >&2; exit 1; }
systemctl is-active --quiet aircrafts-kiosk-server.service ||
  { echo "aircrafts-kiosk-server.service is not active" >&2; exit 1; }
[[ -n "${WAYLAND_DISPLAY:-}" ]] || echo "WARN: run verify from the graphical Wayland session"
pgrep -af '[c]hromium' >/dev/null || echo "WARN: Chromium kiosk process is not running yet"
echo "OK: local server, index, and systemd service verified at $URL"
