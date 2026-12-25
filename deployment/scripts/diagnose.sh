#!/usr/bin/env bash
set -Eeuo pipefail
ENV_FILE="${KIOSK_ENV_FILE:-/etc/aircrafts/kiosk.env}"
[[ -r "$ENV_FILE" ]] && { set -a; source "$ENV_FILE"; set +a; } || true
echo "== host =="; uname -a
echo "== session =="; printf 'user=%s wayland=%s output=%s\n' "$USER" \
  "${WAYLAND_DISPLAY:-unset}" "${KIOSK_DISPLAY_OUTPUT:-unset}"
echo "== service =="; systemctl --no-pager --full status aircrafts-kiosk-server.service || true
echo "== recent server log =="; journalctl --no-pager -u aircrafts-kiosk-server.service -n 80 || true
log_file="${KIOSK_LOG_FILE-/var/log/aircrafts/kiosk-server.log}"
if [[ -n "$log_file" ]]; then
  echo "== kiosk log file ($log_file) =="; tail -n 80 "$log_file" 2>&1 || true
fi
if command -v curl >/dev/null 2>&1; then
  port="${KIOSK_PORT:-8080}"
  echo "== local endpoints =="
  curl --silent --show-error --max-time 3 "http://127.0.0.1:${port}/__kiosk__/healthz" || true
  curl --silent --show-error --max-time 3 "http://127.0.0.1:${port}/__kiosk__/config.json" || true
fi
echo "== display =="
if command -v wlr-randr >/dev/null 2>&1; then wlr-randr || true
else echo "wlr-randr is not installed"; fi
echo "== chromium =="; pgrep -af '[c]hromium' || true
