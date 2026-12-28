# Aircraft Tracker Touchscreen Dashboard

A live, touch-first dashboard for the home ADS-B tracker described in [prd.md](./prd.md). It is designed for an 800x480 Raspberry Pi touchscreen and provides:

- A newest-first list of interesting aircraft seen during the last 30 days
- Sighting counts and last-seen timestamps for each aircraft
- Full-screen aircraft details, including total sightings, and explicit missing-photo handling
- Immediate detail display when a new live interesting aircraft appears
- Automatic screen blanking after two minutes without live aircraft activity
- Visible connection/stale states with automatic 5-second retries
- Raspberry Pi OS Wayland kiosk deployment

## Development

Requires Node.js 20.19+ or 22.12+.

```bash
npm install
npm run dev
```

The runtime API URL is read from [public/config.js](./public/config.js). By
default it uses same-origin `/api`, which avoids browser CORS issues by
proxying through Vite in development and through the Pi kiosk server in
deployment:

```js
window.__AIRCRAFT_DASHBOARD_CONFIG__ = {
  apiBaseUrl: "/api"
};
```

For local development the proxy target defaults to `http://readsb:8000`. Override
it with `VITE_DEV_API_PROXY_TARGET` if needed:

```bash
VITE_DEV_API_PROXY_TARGET=http://other-host:8000 npm run dev
```

`VITE_API_BASE_URL` is also supported at build time, but the runtime file takes precedence so a deployed build can be reconfigured without recompiling.

The dashboard does not contain home coordinates. It obtains the home position
from the FastAPI `GET /config` endpoint.

## Backend contract

The dashboard is wired to the FastAPI OpenAPI document exposed by `readsb:8000`.
[src/api.ts](./src/api.ts) remains the strict compatibility boundary and accepts
the documented fields plus a few harmless aliases.

Expected endpoints:

| Endpoint | Expected payload |
| --- | --- |
| `GET /aircraft/current` | Object with `count` and `aircraft`; aircraft include `hex`, `flight`, `lat`, `lon`, `altitude_ft`, `ground_speed_kt`, `track_deg`, `squawk`, `distance_miles`, `seen_at`, `categories`, `primary_category`, and `visits_30d` |
| `GET /aircraft/interesting?since_hours=720` | Object with `count` and `aircraft`; aircraft include `hex`, `first_seen`, `last_seen`, `last_flight`, `categories`, `primary_category`, and `visits_30d` |
| `GET /categories` | Object with `categories`: `{ id, label, rank }` definitions in rank order (loaded once per session) |
| `GET /config` | Object with `latitude`, `longitude`, and `radius_miles` |

Every current aircraft must have a `hex` identity (aliases `icao`, `icao24`, and `hex_code` are accepted). Optional callsign, position, altitude, speed, distance, squawk, registration, manufacturer, type, owner, and photo fields normalize to `null` when absent. Invalid top-level structures and missing required identities are surfaced as connection errors rather than misrepresented as an empty sky.

Each aircraft's `categories` list (`{ id, label, details }`, in rank order)
drives the dashboard. The first category is shown as a coloured pill, the rest
appear in the Reason column, and automatic detail selection ranks aircraft by
their primary category, then distance, then hex. The rank order comes from
`GET /categories`, falling back to a built-in copy of the tracker's
`CategoryId` order. "Visits (30 days)" shows `visits_30d`.

Older trackers without `categories` still work: the dashboard derives categories
from the comma-separated `interesting_reason` tokens (for example
`first_sighting` becomes New and `many_times` becomes Regular) and shows
`visit_count`, or else `times_seen`, labelled "Visits". On either tracker, a live
emergency squawk (7500, 7600, 7700) adds the Emergency category immediately.
Detail enrichment is fetched from FastAPI `GET /aircraft/{hex}/info`. Missing
fields are filled independently rather than treating a partial record as
complete. The metadata cascade is:

1. FastAPI's cached aircraft info
2. FastAPI's recent history (detail view only, for live/last-seen values)
3. HexDB
4. ADSBDB
5. ADSB.lol's live aircraft database

The cascade stops as soon as registration, manufacturer, type, and owner are
all known. List background lookups skip photos to avoid unnecessary
third-party traffic; photo enrichment runs when a detail view opens. The
adapter understands the field names used by the enrichment sources:

- HexDB-style aircraft fields: `Registration`, `Manufacturer`, `ICAOTypeCode`,
  `Type`, and `RegisteredOwners`.
- ADSB.lol/readsb database fields: `r`, `t`, `desc`, and `own`.
- PlaneSpotters-style photo fields: a `photos` array with nested
  `thumbnail_large` / `thumbnail` image URLs.

Photo candidates are collected in this order: a backend-cached exact photo,
PlaneSpotters by Mode S hex, PlaneSpotters by registration, Wikimedia Commons
by registration, and finally a representative Wikimedia Commons type photo.
Duplicate URLs are removed. If an image fails to load, the detail screen
automatically advances to the next candidate before showing the explicit
no-photo state. Representative type images are labeled as such. Detail photos
use contain-fit scaling so the whole aircraft remains visible in the frame
instead of being cropped.

All third-party calls go through the same-origin development or kiosk proxy.
They are best-effort: a provider outage does not prevent later sources from
being tried. ADSB.lol data is ODbL 1.0; Wikimedia files have per-file licenses
and attribution requirements. PlaneSpotters usage remains subject to its
photo/API terms.

The browser origin must be allowed by FastAPI's CORS configuration when the dashboard and API use different hosts or ports.

## Checks

```bash
npm test
npm run lint
npm run build
```

## Pi kiosk

On an installed Pi kiosk, run `deployment/scripts/update.sh` from the clean
GitHub checkout as its owner. It fast-forwards, installs locked dependencies,
builds, restarts the kiosk, and verifies the local server. See
[docs/KIOSK.md](./docs/KIOSK.md) for first install, prerequisites, and rollback.
