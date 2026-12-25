#!/usr/bin/env bash
set -Eeuo pipefail
ENV_FILE="${KIOSK_ENV_FILE:-/etc/aircrafts/kiosk.env}"
if [[ -r "$ENV_FILE" ]]; then
  set -a
  source "$ENV_FILE"
  set +a
fi
OUTPUT="${1:-${KIOSK_DISPLAY_OUTPUT:-HDMI-A-1}}"
TRANSFORM="${KIOSK_DISPLAY_TRANSFORM:-normal}"
command -v wlr-randr >/dev/null ||
  { echo "wlr-randr is required on Wayland" >&2; exit 1; }
wlr-randr --output "$OUTPUT" --transform "$TRANSFORM"
echo "Set $OUTPUT to $TRANSFORM. Confirm with: wlr-randr"
