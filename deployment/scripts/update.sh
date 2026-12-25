#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${EUID} -eq 0 ]] || { echo "Run with sudo" >&2; exit 1; }
DIST=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dist) DIST="${2:?--dist requires a path}"; shift 2 ;;
    *) echo "usage: $0 --dist /path/to/dist" >&2; exit 2 ;;
  esac
done
APP_ROOT="${APP_ROOT:-/opt/aircrafts}"
KIOSK_USER="${KIOSK_USER:-${SUDO_USER:-}}"
[[ -n "$DIST" && -d "$DIST" && -f "$DIST/index.html" ]] ||
  { echo "--dist must contain index.html" >&2; exit 1; }
DIST="$(readlink -f "$DIST")"
release="${APP_ROOT}/releases/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p "$APP_ROOT/releases"
install -d -m 0755 "$release"
cp -a "$DIST"/. "$release"/
ln -sfn "$release" "${APP_ROOT}/current.new"
mv -Tf "${APP_ROOT}/current.new" "${APP_ROOT}/current"
systemctl try-restart aircrafts-kiosk-server.service || true
if [[ -n "$KIOSK_USER" ]] &&
   pgrep -u "$KIOSK_USER" -f 'chromium.*--kiosk.*http://(127\.0\.0\.1|localhost)' >/dev/null; then
  pkill -TERM -u "$KIOSK_USER" -f 'chromium.*--kiosk.*http://(127\.0\.0\.1|localhost)' || true
  echo "Kiosk browser refresh requested for $KIOSK_USER"
fi
echo "Active release: $release"
