#!/usr/bin/env bash
set -Eeuo pipefail
[[ ${EUID} -eq 0 ]] || { echo "Run with sudo" >&2; exit 1; }
APP_ROOT="${APP_ROOT:-/opt/aircrafts}"
current="$(readlink -f "$APP_ROOT/current" 2>/dev/null || true)"
target="${1:-}"
if [[ -z "$target" || "$target" == "previous" ]]; then
  target="$(find "$APP_ROOT/releases" -mindepth 1 -maxdepth 1 -type d ! -path "$current" -printf '%T@ %p\n' |
    sort -nr | sed -n '1s/^[^ ]* //p')"
else
  target="$(readlink -f "$APP_ROOT/releases/$target" 2>/dev/null || true)"
fi
[[ -n "$target" && -f "$target/index.html" && "$target" == "$APP_ROOT/releases/"* ]] ||
  { echo "No valid release to roll back to" >&2; exit 1; }
ln -sfn "$target" "$APP_ROOT/current.new"
mv -Tf "$APP_ROOT/current.new" "$APP_ROOT/current"
systemctl restart aircrafts-kiosk-server.service
echo "Rolled back to: $target"
