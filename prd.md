# PRD: Aircraft Tracker Touchscreen Dashboard

**Status:** Draft
**Owner:** ercenk
**Last updated:** 2026-08-29

## Context

This PRD covers the **touchscreen dashboard UI** for a home ADS-B aircraft tracking system. The backend is already built and running:

- A Raspberry Pi 3 runs `readsb` + `tar1090`, decoding ADS-B signals from an RTL-SDR + antenna, and a FastAPI service (`main.py`) that polls `readsb`, logs sightings within a 1-mile radius to SQLite, classifies aircraft as "interesting" (military, emergency squawk, helicopter, low altitude, circling, rare type, watchlist match), and enriches new aircraft with registration/type/photo from hexdb.io and planespotters.net.
- A separate Raspberry Pi 4 drives a 4" HDMI touchscreen (800x480, resistive touch) and will run a Chromium kiosk pointed at the dashboard this PRD describes.

This document scopes the dashboard UI specifically — the API it consumes is treated as a stable dependency, not something this PRD changes.

## Problem Statement

Right now, aircraft data logged by the tracker is only accessible via raw JSON API calls (curl, REST Client). There's no glanceable, always-on way to see what's currently overhead, review what's been flagged as interesting, or look up details (photo, registration, type) without SSHing in or hitting an API client. A dedicated touchscreen display sitting in the house would make the system actually usable day-to-day instead of a backend-only project.

## Goals

1. At-a-glance visibility: anyone glancing at the screen can see what aircraft are currently within range within 2 seconds, no interaction required.
2. Drill-down in one tap: tapping any aircraft (from list or map) surfaces its photo, registration, type, and live flight data in under 1 second (cache permitting).
3. Runs unattended indefinitely: the display auto-starts on boot, recovers from the backend being briefly unreachable, and requires no daily maintenance.
4. Comfortable on the target hardware: fully usable — text legible, touch targets tappable — on an 800x480 4" panel, not just a scaled-down desktop layout.
5. Surfaces "interesting" aircraft distinctly, so flagged sightings (military, emergency squawk, rare type, watchlist match) are noticeably different from routine traffic without needing to read every row.

## Non-Goals

- **Historical/timeline browsing UI** — the `/aircraft/timeline` and `/aircraft/{hex}/history` endpoints exist but this dashboard is a live/current view only. A history browser is a plausible future screen, not part of this version.
- **Watchlist management UI** — adding/removing watchlist entries stays a `curl`/REST-client operation for now; building touch-friendly CRUD for this is deferred.
- **Multi-display sync** — no assumption that more than one physical display will show this dashboard simultaneously; if that happens later, state (e.g. which aircraft is selected) is not expected to sync between them.
- **User accounts/auth** — this is a single-household LAN tool with no login, since the API itself has none.
- **Alerting/notifications** (push, sound, etc.) for interesting aircraft — this version is passive-glance only; an alert layer is a future consideration.

## User Stories

- As the person glancing at the display, I want to see a live list of aircraft currently within range so I know what's overhead without checking my phone or SSHing in.
- As the person glancing at the display, I want aircraft flagged "interesting" to be visually distinct in the list so I notice them without reading every row.
- As the person interacting with the display, I want to tap an aircraft and see its photo and properties so I can identify what it actually is.
- As the person interacting with the display, I want to switch to a map view and see aircraft positions relative to my house so I get spatial context the list doesn't give me.
- As the person interacting with the display, I want to tap a plane icon on the map and get the same detail view as tapping it in the list, so the two views feel consistent.
- As the person who just installed this, I want the screen to come back to a working, correctly-oriented, kiosk view automatically after a power cycle, so I never have to SSH in just to get the display working again.
- As the person glancing at the display when nothing is nearby, I want a clear "nothing in range" state rather than a blank or ambiguous screen, so I know the system is working, not broken.
- As the person glancing at the display when the backend is unreachable, I want a clear connection-error indicator rather than silently stale or frozen data, so I know to go check the Pi.

## Requirements

### Must-Have (P0)

**List view**
- Displays all aircraft from `/aircraft/current`, refreshed on a polling interval (currently 5s).
- Each row shows: flight/callsign (or hex if callsign is blank), altitude, distance, and an "interesting" badge if applicable.
- Empty state: distinct "nothing in range" message when the list is empty, not a blank screen.
- Acceptance criteria:
  - [ ] Given aircraft are in range, when the list view loads, then all of them appear sorted by distance ascending.
  - [ ] Given an aircraft is flagged interesting (present in `/aircraft/interesting`), when it appears in the list, then it shows a visually distinct badge.
  - [ ] Given no aircraft are in range, when the list view loads, then an explicit "nothing in range" message is shown instead of an empty list.

**Map view**
- Live Leaflet map centered on home coordinates (from `/config`), with a marker for home and one marker per in-range aircraft, updated on the same polling interval.
- Interesting aircraft markers are visually distinct from routine ones (e.g. color).
- Acceptance criteria:
  - [ ] Given the map view is opened, when it loads, then it centers on home coordinates from `/config`, not a hardcoded location.
  - [ ] Given an aircraft moves between polls, when the map updates, then its existing marker moves rather than a duplicate marker being created.
  - [ ] Given an aircraft leaves range, when the next poll completes, then its marker is removed from the map.

**Detail view**
- Tapping an aircraft (list row or map marker) opens a full-screen detail view with: photo (or explicit "no photo available" state), registration, manufacturer, type, owner, and live altitude/speed/distance/squawk.
- A back control returns to whichever view (list or map) was active before.
- Acceptance criteria:
  - [ ] Given an aircraft has a cached or fetchable photo, when its detail view opens, then the photo renders.
  - [ ] Given an aircraft has no available photo, when its detail view opens, then an explicit "no photo available" placeholder shows instead of a broken image icon.
  - [ ] Given the detail view is open, when the back control is tapped, then the previously active view (list or map) is shown again.

**Navigation**
- Top-level tab bar switches between List and Map views; only one view visible at a time (not side-by-side), given the 800x480 target screen.
- Acceptance criteria:
  - [ ] Given the dashboard loads, when no tab has been tapped yet, then List is the default active view.
  - [ ] Given a tab is tapped, when the view switches, then the previously active view is fully hidden, not just visually behind the new one.

**Resilience**
- If the backend API is unreachable, the status line shows a clear "connection error — retrying" state rather than silently freezing on stale data.
- Polling resumes automatically without requiring a page reload once the backend becomes reachable again.
- Acceptance criteria:
  - [ ] Given the backend becomes unreachable mid-session, when the next poll fails, then the status line updates to an explicit error state within one polling interval.
  - [ ] Given the backend was unreachable and becomes reachable again, when the next poll succeeds, then the dashboard resumes normal updates without a manual reload.

**Kiosk deployment**
- Chromium auto-launches in fullscreen kiosk mode on boot, pointed at the dashboard URL, with the display correctly oriented (landscape) and no visible browser chrome, address bar, or OS desktop.
- Acceptance criteria:
  - [ ] Given the Pi 4 is power-cycled, when it finishes booting, then the dashboard is visible fullscreen with no manual intervention.
  - [ ] Given the kiosk is running, when the screen is observed, then no browser UI (tabs, address bar, notifications) is visible.

### Nice-to-Have (P1)

- Tapping a plane icon on the map briefly highlights/pulses it before opening the detail view, so the tap target is confirmed before the screen transitions.
- A subtle visual/haptic-style feedback on tap (e.g. brief background flash) for touch targets, since the resistive touchscreen has no native tap feedback.
- Auto-return to List view after N seconds of inactivity on the detail view, so the display doesn't get stuck showing one aircraft's detail indefinitely.
- Distinguishing between different "interesting" reasons visually (e.g. different badge colors for military vs. emergency squawk vs. rare type) rather than one generic badge.

### Future Considerations (P2)

- A history/timeline view reusing `/aircraft/timeline` and `/aircraft/{hex}/history`, for reviewing what passed over earlier in the day.
- Touch-friendly watchlist management (add/remove entries from the UI instead of curl).
- Push/sound alerting when an interesting aircraft enters range, for cases where no one is looking at the screen.
- Support for a second, larger display (the 7"/9" framed panel) with the original 3-panel side-by-side layout, if that hardware gets used later — would need to be a responsive variant rather than a replacement for the 4" tabbed layout.

## Success Metrics

This is a single-user home project, so metrics are informal rather than statistical, but still worth defining explicitly:

- **Correctness**: over a week of normal operation, the dashboard shows zero cases of stale data being mistaken for live data (i.e. connection errors are always visibly flagged).
- **Reliability**: the kiosk survives at least 7 days of continuous uptime and at least 3 deliberate power cycles without manual intervention beyond power-on.
- **Usability**: every list row and map marker is tappable on the first attempt on the physical 4" touchscreen (informal test: 10 taps, 10 successful detail-view opens).
- **Latency**: time from tap to detail view populated with photo/properties is under 2 seconds on a cache hit (aircraft already enriched) and under 5 seconds on a cache miss (first-time lookup).

## Open Questions

- Should the "interesting" badge be a single generic style, or differentiate by reason (military vs. emergency vs. rare-type)? — deferred to P1, needs a decision before implementing.
- Should the detail view auto-dismiss after inactivity, and if so, what timeout feels right in practice? — needs to be tuned empirically once the display is in daily use, not decided upfront.
- If the spare Pi 3 or the 7"/9" panel gets used for a second display later, should it show the exact same dashboard, or a different layout/view? — no decision needed now, flagged for when that hardware actually gets used.

## Timeline Considerations

No hard deadline — this is a personal project. Suggested phasing:
1. **Phase 1 (this PRD's P0 scope)**: List, Map, Detail views, kiosk deployment on the Pi 4 + 4" display.
2. **Phase 2 (P1)**: Polish pass — tap feedback, auto-return timeout, differentiated interesting badges.
3. **Phase 3 (P2)**: History view, watchlist UI, alerting — only if the daily-use experience from Phase 1/2 creates real demand for them.