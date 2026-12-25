#!/usr/bin/env bash
set -Eeuo pipefail

fail() {
  echo "$*" >&2
  exit 1
}

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
update_from_checkout() {
  [[ $EUID -ne 0 ]] || fail "Run without sudo as the checkout owner."
  cd -- "$script_dir/../.."
  [[ -O . && -O .git ]] || fail "Run as the checkout owner."
  local status branch remote upstream
  status="$(git status --porcelain --untracked-files=all)"
  [[ -z "$status" ]] || fail "The checkout must be clean (including untracked files)."
  branch="$(git symbolic-ref --quiet HEAD)" || fail "Check out a branch with a GitHub upstream."
  remote="$(git for-each-ref --format='%(upstream:remotename)' "$branch")"
  [[ -n "$remote" && "$remote" != "." ]] || fail "Configure a GitHub upstream for the current branch."
  git fetch --prune -- "$remote"
  upstream="$(git rev-parse --verify '@{upstream}')" || fail "Cannot resolve the fetched upstream."
  git merge-base --is-ancestor HEAD "$upstream" ||
    fail "Cannot fast-forward: the checkout has commits not present upstream."
  git merge --ff-only "$upstream"
  npm ci
  npm run build
  sudo "$script_dir/update.sh" --dist "$PWD/dist" --restart-and-verify
}

if [[ $# -eq 0 ]]; then
  update_from_checkout
  exit
fi

[[ $EUID -eq 0 ]] || fail "Run with sudo to publish a prebuilt dist."
DIST=""
RESTART_AND_VERIFY=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --dist) DIST="${2:?--dist requires a path}"; shift 2 ;;
    --restart-and-verify) RESTART_AND_VERIFY=true; shift ;;
    *) echo "usage: $0 [--dist /path/to/dist]" >&2; exit 2 ;;
  esac
done
APP_ROOT="${APP_ROOT:-/opt/aircrafts}"
service="aircrafts-kiosk-server.service"
browser_pattern='chromium.*--kiosk([[:space:]]|$).*http://(127\.0\.0\.1|localhost):'
[[ -n "$DIST" && -d "$DIST" && -f "$DIST/index.html" ]] ||
  fail "--dist must contain index.html"
if $RESTART_AND_VERIFY; then
  KIOSK_USER="${KIOSK_USER:-$(systemctl show --property=User --value "$service")}"
  [[ -n "$KIOSK_USER" ]] || fail "Cannot determine the kiosk user; is $service installed?"
else
  KIOSK_USER="${KIOSK_USER:-${SUDO_USER:-}}"
fi
DIST="$(readlink -f "$DIST")"
release="${APP_ROOT}/releases/$(date -u +%Y%m%dT%H%M%SZ)-$$"
mkdir -p "$APP_ROOT/releases"
install -d -m 0755 "$release"
cp -a "$DIST"/. "$release"/
ln -sfn "$release" "${APP_ROOT}/current.new"
mv -Tf "${APP_ROOT}/current.new" "${APP_ROOT}/current"

if $RESTART_AND_VERIFY; then
  recovery="New release selected at $release. To restore the previous release, run: sudo $script_dir/rollback.sh"
  systemctl restart "$service" || fail "Could not restart $service. $recovery"
  "$script_dir/verify.sh" || fail "Kiosk server verification failed. $recovery"
  if browser_pid="$(pgrep -o -u "$KIOSK_USER" -f "$browser_pattern")"; then
    kill -TERM "$browser_pid" || fail "Could not stop kiosk Chromium (PID $browser_pid). $recovery"
    for ((attempt = 0; attempt < 15; attempt++)); do
      if new_pid="$(pgrep -o -u "$KIOSK_USER" -f "$browser_pattern")" && [[ "$new_pid" != "$browser_pid" ]]; then
        echo "Kiosk browser refreshed for $KIOSK_USER (PID $new_pid)"
        break
      fi
      sleep 1
    done
    (( attempt < 15 )) || fail "Kiosk Chromium did not relaunch. Check the graphical session. $recovery"
  elif [[ $? -eq 1 ]]; then
    echo "WARN: kiosk Chromium was not running for $KIOSK_USER; graphical login is needed to start it." >&2
  else
    fail "Could not check kiosk Chromium for $KIOSK_USER. $recovery"
  fi
else
  # First install publishes before the service is enabled.
  systemctl try-restart "$service" || true
  if [[ -n "$KIOSK_USER" ]] &&
     pgrep -u "$KIOSK_USER" -f "$browser_pattern" >/dev/null; then
    pkill -TERM -u "$KIOSK_USER" -f "$browser_pattern" || true
    echo "Kiosk browser refresh requested for $KIOSK_USER"
  fi
fi
echo "Active release: $release"
