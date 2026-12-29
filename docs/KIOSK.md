# Raspberry Pi 4 kiosk deployment

This is the P0 deployment for Raspberry Pi OS Desktop Bookworm or newer using
Wayland/labwc. It does not install packages or run privileged commands by
itself. The files under `deployment/` are templates and scripts intended to
be run on the Pi by an administrator.

## Architecture and configuration

The Pi serves the Vite `dist/` directory on loopback with the dependency-free
Python server. Chromium opens `http://127.0.0.1:${KIOSK_PORT}/` (8080 by
default), while the FastAPI service remains on its own LAN host. Browser API
calls go to same-origin `/api/*`; the local kiosk server proxies those requests
to `KIOSK_API_BASE_URL` so FastAPI does not need to allow browser CORS. The
server provides:

* `GET /__kiosk__/healthz` — local liveness check.
* `GET /config.js` — `window.__AIRCRAFT_DASHBOARD_CONFIG__` containing the
  local `apiBaseUrl` (`/api`; the `/__kiosk__/config.js` alias is also
  available).
* `GET /__kiosk__/config.json` — the local API path plus the upstream target as JSON for diagnostics.
* `GET /api/*` — a no-cache proxy to `KIOSK_API_BASE_URL`.
* `GET /enrichment/hexdb/{hex}` and `GET /enrichment/planespotters/{hex}` —
  optional detail-view enrichment fallbacks with the required descriptive
  PlaneSpotters User-Agent.

The app loads `/config.js` before its API client. This keeps the remote API
address configurable without changing the local kiosk URL. Do not put
credentials in `KIOSK_API_BASE_URL`.

## First install

Build the app as usual and copy `dist/` to the Pi (for example with `scp`).
Then, on the Pi, from this repository:

```sh
sudo ./install.sh --dist /home/pi/releases/aircrafts-dist
sudoedit /etc/aircrafts/kiosk.env
```

Set `KIOSK_API_BASE_URL` to the FastAPI Pi's reachable `http(s)` URL. Leave
`KIOSK_HOST=127.0.0.1` unless another local device must access the dashboard.
`KIOSK_PORT` controls both the server and the derived Chromium URL. Only set
`KIOSK_DASHBOARD_URL` when a custom local path is needed; it must use the same
port (the browser wrapper rejects a mismatched host or port).
The installer preserves an existing environment file. It creates an atomic
release at `/opt/aircrafts/current`, enables the static server, and installs
Chromium's desktop autostart entry for the invoking user. Log out and back in
(or reboot) after editing the file.

The installer expects Chromium and `curl` to already be present. Install
required OS packages through the normal Raspberry Pi OS administration process;
this deployment does not use `apt`. `curl` is required: Chromium is not
started until the local health endpoint responds, and the wrapper retries
indefinitely with a status message every 10 seconds.

## Orientation and autostart

From the logged-in Wayland desktop, inspect the output name and set landscape:

```sh
wlr-randr
/opt/aircrafts/bin/set-landscape.sh HDMI-A-1
```

Use the actual connected output name (`HDMI-A-1`, `HDMI-1`, etc.). Wayland
uses `wlr-randr`; do not use `xrandr` for this setup. For a display physically
mounted upside down, set `KIOSK_DISPLAY_TRANSFORM=180` in
`/etc/aircrafts/kiosk.env`. The Chromium wrapper applies this output transform
on every graphical login, so it survives a power cycle. The desktop autostart
launches Chromium only after graphical login
and passes `--ozone-platform=wayland` and kiosk/fullscreen flags. If Chromium
exits, the wrapper waits two seconds and launches it again.

## Update and rollback

For an already installed kiosk with a local GitHub checkout and Node.js 20.19+
or 22.12+, run this from the checkout as its owner (not with `sudo`):

```sh
./update.sh
```

These scripts (`install.sh`, `update.sh`, `rollback.sh`, `verify.sh`) live at
the repository root. The old `deployment/scripts/` paths remain as thin
wrappers, so a checkout still running the previous `update.sh` updates cleanly.

For an older checkout, first run `git pull --ff-only` once to get the new
script. The branch must have a GitHub upstream and the checkout must have no
tracked or untracked changes. The updater refuses local-only or diverged
commits. It fast-forwards, runs `npm ci` and `npm run build` as the checkout
owner, and uses `sudo` only to publish to `/opt/aircrafts` and restart and
verify the installed service. An active kiosk Chromium is restarted via the
desktop wrapper. If no kiosk browser is running, the update verifies the
server and warns that a graphical login is needed to start the browser.

To deploy a prebuilt bundle instead, copy a complete `dist/` to the Pi and
run:

```sh
sudo ./update.sh --dist /home/pi/releases/new-dist
./verify.sh
```

Both modes use a timestamped release directory and an atomic `current`
symlink. If the source updater reports a restart or verification failure,
it leaves the previous release available for manual rollback. To return to
the most recent other release:

```sh
sudo ./rollback.sh
```

Or choose a release directory name shown by:

```sh
find /opt/aircrafts/releases -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort
sudo ./rollback.sh 20260829T120000Z-1234
```

Keep at least one known-good release until the new one has passed verification.

`update.sh` publishes only the built app. After changes to
`deployment/kiosk_server.py`, the systemd unit, or other deployment files,
rerun `sudo ./install.sh --dist "$PWD/dist"` from the
updated checkout. It keeps the existing `/etc/aircrafts/kiosk.env`.

## Boot verification

Run this from the Wayland desktop after a reboot:

```sh
./verify.sh
curl -fsS http://127.0.0.1:8080/__kiosk__/config.json
```

Expected results are an `OK` line, an active `aircrafts-kiosk-server.service`,
and a Chromium window with no tabs, address bar, notifications, or desktop
visible. The browser may show the dashboard's own backend-connection error
while the FastAPI host is unavailable; that is distinct from a failed local
server.

## Diagnostics and recovery

```sh
deployment/scripts/diagnose.sh
systemctl --no-pager status aircrafts-kiosk-server.service
journalctl -u aircrafts-kiosk-server.service -b --no-pager
```

### Kiosk server log

The Pi's journal is cleared on reboot, so the kiosk server also writes a
rotating log that persists (1 MB per file, current plus 3 backups):

```sh
tail -F /var/log/aircrafts/kiosk-server.log
ls -l /var/log/aircrafts/
```

It records startup settings, each failed or retried upstream request (path,
duration, error), upstream requests slower than 2 s, and `UI connection_error`
/ `UI connection_recovered` lines when the screen starts or stops showing a
connection error. Fast successful requests are not logged. Set
`KIOSK_LOG_FILE` in `/etc/aircrafts/kiosk.env` to change the path (the
service can only write under `/var/log/aircrafts`), or leave it empty to log
only to the journal.

The proxy retries idempotent API and enrichment GETs on DNS failures, refused
or reset connections, timeouts, and HTTP 502/503/504. It makes up to 3
attempts and finishes every proxied request, including DNS lookups (capped at
2 s each) and slow response bodies, within 15 s. Each attempt has a 3 s
connect and 8 s read timeout. It does not retry other HTTP errors. If DNS
fails or stalls, it reuses the upstream's last resolved address for up to an
hour. The dashboard keeps showing the last good data
and shows the connection error only after 3 consecutive failed polls or once
its data is 30 s old.

Check that the FastAPI host is reachable from the Pi, that the configured
`KIOSK_API_BASE_URL` has no typo, and that the display output is connected.
The service is restarted automatically on failure; Chromium is restarted by
the autostart wrapper on crash. A complete graphical-session failure still
requires the normal Pi display-manager/login recovery. To force a clean
Chromium profile (which removes local browser state), stop Chromium, move
`KIOSK_CHROMIUM_PROFILE` aside, and log in again.

Never expose the static server beyond the trusted LAN without adding
authentication and TLS; the default loopback binding is intentional.
