#!/usr/bin/env bash
set -Eeuo pipefail

ENV_FILE="${KIOSK_ENV_FILE:-/etc/aircrafts/kiosk.env}"
if [[ -r "$ENV_FILE" ]]; then
  set -a
  # The installer creates this root-owned file; it contains settings only.
  source "$ENV_FILE"
  set +a
fi
PROFILE="${KIOSK_CHROMIUM_PROFILE:-${HOME}/.config/chromium-aircrafts-kiosk}"
PORT="${KIOSK_PORT:-8080}"
OUTPUT="${KIOSK_DISPLAY_OUTPUT:-HDMI-A-1}"
TRANSFORM="${KIOSK_DISPLAY_TRANSFORM:-normal}"

[[ "$PORT" =~ ^[0-9]+$ ]] && ((PORT >= 1 && PORT <= 65535)) ||
  { echo "KIOSK_PORT must be an integer between 1 and 65535" >&2; exit 1; }
URL="${KIOSK_DASHBOARD_URL:-http://127.0.0.1:${PORT}/}"
if [[ -n "${KIOSK_DASHBOARD_URL:-}" ]] &&
   [[ ! "$URL" =~ ^http://(127\.0\.0\.1|localhost):${PORT}(/|$) ]]; then
  echo "KIOSK_DASHBOARD_URL must use the local kiosk host and KIOSK_PORT=$PORT" >&2
  exit 1
fi

command -v curl >/dev/null 2>&1 ||
  { echo "curl is required to gate Chromium on a healthy local server" >&2; exit 1; }
command -v chromium >/dev/null 2>&1 && BROWSER=chromium ||
  { command -v chromium-browser >/dev/null 2>&1 && BROWSER=chromium-browser; } ||
  { echo "Chromium is not installed" >&2; exit 1; }
[[ -n "${WAYLAND_DISPLAY:-}" ]] ||
  { echo "No Wayland session; kiosk must start after graphical login" >&2; exit 1; }

mkdir -p "$PROFILE"
if command -v wlr-randr >/dev/null 2>&1; then
  wlr-randr --output "$OUTPUT" --transform "$TRANSFORM" ||
    echo "Warning: could not set Wayland output $OUTPUT to $TRANSFORM" >&2
fi
health_url="http://127.0.0.1:${PORT}/__kiosk__/healthz"

wait_for_server() {
  local waited=0
  echo "[kiosk] Waiting for local server at $health_url ..."
  while ! curl --silent --fail --connect-timeout 1 --max-time 3 \
      "$health_url" >/dev/null; do
    sleep 1
    waited=$((waited + 1))
    if (( waited % 10 == 0 )); then
      echo "[kiosk] Local server is not healthy after ${waited}s; retrying ..."
    fi
  done
  echo "[kiosk] Local server is healthy; launching Chromium at $URL"
}

while :; do
  wait_for_server
  "$BROWSER" \
    --user-data-dir="$PROFILE" \
    --ozone-platform=wayland \
    --enable-features=UseOzonePlatform \
    --kiosk --start-fullscreen --noerrdialogs --disable-infobars \
    --disable-session-crashed-bubble --disable-features=Translate,MediaRouter \
    --no-first-run --password-store=basic --touch-events=enabled \
    --overscroll-history-navigation=0 --check-for-update-interval=31536000 \
    "$URL" || true
  sleep 2
done
