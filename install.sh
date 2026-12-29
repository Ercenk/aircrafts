#!/usr/bin/env bash
set -Eeuo pipefail

if [[ ${EUID} -ne 0 ]]; then
  echo "Run on the Pi with sudo: sudo $0 --dist /path/to/dist" >&2
  exit 1
fi
DIST=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dist) DIST="${2:?--dist requires a path}"; shift 2 ;;
    *) echo "usage: $0 --dist /absolute/path/to/dist" >&2; exit 2 ;;
  esac
done
[[ -n "$DIST" && -d "$DIST" && -f "$DIST/index.html" ]] ||
  { echo "--dist must point to a Vite dist directory containing index.html" >&2; exit 1; }
DIST="$(readlink -f "$DIST")"
REPO_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$REPO_DIR/deployment"
APP_ROOT="${APP_ROOT:-/opt/aircrafts}"
KIOSK_USER="${KIOSK_USER:-${SUDO_USER:-$(id -un)}}"
KIOSK_HOME="$(getent passwd "$KIOSK_USER" | cut -d: -f6)"
[[ -n "$KIOSK_HOME" && -d "$KIOSK_HOME" ]] || { echo "unknown kiosk user: $KIOSK_USER" >&2; exit 1; }

install -d -o "$KIOSK_USER" -g "$(id -gn "$KIOSK_USER")" "$APP_ROOT" "$APP_ROOT/bin" "$APP_ROOT/releases"
install -m 0755 "$DEPLOY_DIR/kiosk_server.py" "$APP_ROOT/bin/kiosk_server.py"
install -m 0755 "$DEPLOY_DIR/bin/kiosk-server.sh" "$APP_ROOT/bin/kiosk-server.sh"
install -m 0755 "$DEPLOY_DIR/bin/kiosk-browser.sh" "$APP_ROOT/bin/kiosk-browser.sh"
install -m 0755 "$DEPLOY_DIR/scripts/set-landscape.sh" "$APP_ROOT/bin/set-landscape.sh"
install -d -m 0755 /etc/aircrafts
chmod 0755 /etc/aircrafts
install -d -m 0755 -o "$KIOSK_USER" -g "$(id -gn "$KIOSK_USER")" /var/log/aircrafts
if [[ ! -e /etc/aircrafts/kiosk.env ]]; then
  install -m 0644 "$DEPLOY_DIR/config/kiosk.env.example" /etc/aircrafts/kiosk.env
  sed -i "s|^KIOSK_APP_ROOT=.*|KIOSK_APP_ROOT=$APP_ROOT|" /etc/aircrafts/kiosk.env
  sed -i "s|^KIOSK_CHROMIUM_PROFILE=.*|KIOSK_CHROMIUM_PROFILE=$KIOSK_HOME/.config/chromium-aircrafts-kiosk|" /etc/aircrafts/kiosk.env
fi
install -m 0644 "$DEPLOY_DIR/systemd/aircrafts-kiosk-server.service" \
  /etc/systemd/system/aircrafts-kiosk-server.service
sed -i "s|^ExecStart=.*|ExecStart=$APP_ROOT/bin/kiosk-server.sh|" \
  /etc/systemd/system/aircrafts-kiosk-server.service
sed -i "s|^User=.*|User=$KIOSK_USER|" \
  /etc/systemd/system/aircrafts-kiosk-server.service
install -d -m 0755 "$KIOSK_HOME/.config/autostart"
install -m 0644 "$DEPLOY_DIR/autostart/aircrafts-kiosk.desktop" \
  "$KIOSK_HOME/.config/autostart/aircrafts-kiosk.desktop"
chown -R "$KIOSK_USER:$(id -gn "$KIOSK_USER")" "$KIOSK_HOME/.config/autostart"

APP_ROOT="$APP_ROOT" "$REPO_DIR/update.sh" --dist "$DIST"
systemctl daemon-reload
systemctl enable --now aircrafts-kiosk-server.service
echo "Installed. Edit /etc/aircrafts/kiosk.env, then log out/in (or reboot)."
