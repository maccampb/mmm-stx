# MMM-stx: scope

Status: V0.1.0 implemented, uncommitted, pending review and Pi verification.

## Goal
MagicMirror² module that shows live ADS-B traffic from a Stratux receiver as a
flight list.

## Decisions so far
- Written from scratch; no code reused from other MagicMirror modules.
- npm libraries allowed. Runtime dependency: `ws` (WebSocket client), pinned.
- Stratux and MagicMirror are on the same LAN, always on.
- Data: ADS-B 1090ES traffic only (v0.1.0).
- Display: flight list first; radar on roadmap.
- Testing: mock Stratux WebSocket feed (simulator); no LAN access by Claude;
  local dev server on Mike's Mac only, viewed by Mike in Safari.

## Assumptions (change if wrong)
- Module name `MMM-stx` (main file `MMM-stx.js`). Repo is `mmm-stx`, so
  install is `git clone <repo> MMM-stx` inside `modules/`.
- Target host: Raspberry Pi 5, Debian 13 (trixie) aarch64, npm
  11.17.0. Node confirmed v20.19.2; `engines.node` set to `>=20.17`.
  MagicMirror version still to confirm. Node 20 has no stable global
  WebSocket, so `ws` is required (consistent with the plan).
- Ownship position: GPS from Stratux (`/situation`) is always preferred.
  Distance and bearing are always computed locally from the reference point
  (one code path; matches Stratux `Distance` to 1 m in the capture), so
  Stratux's `Distance`/`Bearing`/`BearingDist_valid` are not used. Fixed `homeLat`/`homeLng` config is used only while GPS
  is unavailable/invalid (computed locally) and switches back when a fix
  returns. The UI shows which source is active.

## Architecture
- `node_helper.js`: owns two `ws` connections, `/traffic` (targets) and
  `/situation` (ownship GPS validity/position); each reconnects with
  backoff; in-memory table keyed by ICAO; stale expiry; filtering; throttled `socketNotificationReceived` updates to the front end.
- `MMM-stx.js`: renders table, "Stratux offline" and "no traffic" states.
- `lib/` (own code): message parsing/validation, filter, unit conversion,
  great-circle distance/bearing.
- Browser never contacts Stratux directly.
- Targets without a valid position are listed after positioned ones with
  "no position" for distance/bearing (changed in V0.1.1); targets older than
  `staleSeconds` are dropped. Staleness uses the Pi's own receive time plus
  Stratux `Age` (the Pi and Stratux clocks may differ; never compare
  Stratux timestamps to the Pi clock).
- All targets arriving on `/traffic` are listed regardless of source (1090ES
  or UAT); no UAT-specific work in v0.1.0.
- `ExtrapolatedPosition: true` targets are flagged in the list.
- `host` and `port` are validated (hostname/IP only, port 1-65535); URLs are
  built by the module, never taken from config verbatim.
- GPS/fixed-home switching uses hysteresis (N seconds of consistent state) to
  avoid flapping.
- Callsign/tail text comes off the air: render with `textContent` only, never
  as HTML.

## v0.1.0 features
- Columns: callsign, altitude, speed, track, vertical trend, distance and
  bearing; sorted by distance. Optional columns: squawk, registration, ICAO
  hex. Callsign falls back to registration, then ICAO hex, when `Tail` is
  empty.
- Config: `host`, `port`, `maxAircraft`, `maxRange`, `minAlt`, `maxAlt`,
  `hideOnGround`, `staleSeconds`, `updateIntervalMs`, `homeLat`, `homeLng`,
  `columns`, plus per-quantity units:
  - `altitudeUnit`: `"ft"` (default) or `"m"`; also applies to vertical speed
    (`ft/min` or `m/s`) and `minAlt`/`maxAlt`.
  - `speedUnit`: `"kt"` (default), `"kmh"` or `"mph"`.
  - `distanceUnit`: `"nm"` (default), `"km"` or `"mi"`; also applies to
    `maxRange`.
  Filters (`maxRange`, `minAlt`, `maxAlt`) are interpreted in the configured
  units. Stratux data stays in native units (ft, kt, ft/min, metres) inside
  `lib/`; conversion happens only at filter/display time. Invalid unit values
  log a warning and fall back to the default.
- Connection status indicator.

## Live Stratux
- A real Stratux is assumed present on the LAN; the module is designed against
  its live API (`/traffic`, `/situation`, `/status`).
- Claude does not contact it. Mike runs any capture/verification commands and
  shares the output; Mike supplies the host/IP in config.

## Verified against live capture (Stratux 0.5.0, 2026-12-10, 30 s)
- `/traffic` WS sends one full JSON object per target update (about 13
  msgs/s for 6 targets): keep a table keyed by `Icao_addr` and throttle UI.
- Used: `Icao_addr` (int), `Tail` (callsign, empty for ~6% of msgs), `Reg`,
  `Lat`/`Lng`, `Alt` (ft), `Speed` (kt), `Track` (deg), `Vvel` (ft/min),
  `Distance` (metres; matches haversine from ownship), `Bearing` (deg),
  `BearingDist_valid`, `Position_valid`, `OnGround`, `Squawk`, `Age` (s),
  `Emitter_category`, `TargetType`, `Timestamp` (ISO, UTC).
- 22% of msgs have `Position_valid:false` (Mode-S only): listed as "no position".
- Ignore `DistanceEstimated*` (unstable) and `Last_*` fields (device-uptime
  clock, year 0001); use `Age` for staleness.
- `/situation` WS (about 9 msgs/s) has the same keys as `/getSituation`;
  GPS validity: `GPSFixQuality` > 0 plus `/getStatus` `GPS_connected` and
  `GPS_solution`. Position: `GPSLatitude`/`GPSLongitude`.
- `/getStatus` has `ES_traffic_targets_tracking`, `Version`, `GPS_*`.
- Still to confirm: no-GPS-fix behaviour (`BearingDist_valid` false, fix
  quality 0); fixtures are synthetic.
- `GPSAltitudeMSL`, `GPSHeightAboveEllipsoid`, `GPSGeoidSep` are feet
  (confirmed: MSL + geoid sep = ellipsoid height; sep matches local geoid).

## Dev/test setup (needs Mike's yes each session before any server starts)
- Mac: MagicMirror in serveronly mode with this module linked from the repo,
  fed by the mock Stratux; Mike views in Safari (logic/layout only).
- Final visual check is on the Pi (Electron/Chromium): Mike installs and runs
  (`git pull`, `npm install`, restart MagicMirror); Claude does not deploy.
- Captures (`tools/capture.sh`, `captures/` gitignored) are for private
  analysis only. Fixtures are invented by `tools/make-fixtures.js`; real
  captures are never committed.
- Mac dev needs a MagicMirror checkout (outside this repo, dev only) installed
  with `npm install`; I ask before any download or server start.
- Mock/UI throttle default 1 s; `updateDom(0)` to avoid flicker on the Pi.

## Tests
- `node:test`; mock Stratux server via `ws` WebSocketServer with scripted
  traffic (movement, stale, reconnect, malformed messages).
- Unit tests for parsing, filtering, expiry, unit conversion (all unit combinations), geo math, callsign fallback,
  GPS/home switching with hysteresis, config validation.

## Docs (all updated with each version)
`README.md` (install/config), `docs/USER_GUIDE.md`, `docs/ARCHITECTURE.md`,
`CHANGELOG.md`, version in every file header, commented code, MIT license file
(MIT, confirmed).

## Repository layout
`MMM-stx.js`, `node_helper.js`, `MMM-stx.css`, `lib/`, `test/` (+
`test/fixtures/`, mock Stratux), `tools/` (`capture.sh`, `make-fixtures.js`),
`docs/`, `README.md`, `CHANGELOG.md`, `LICENSE`, `package.json` +
`package-lock.json` (committed).

## Roadmap
- later: radar/polar scope view (hand-drawn SVG/canvas; ask before adding libs).
- Later: aircraft type/registration lookup (offline file), UAT 978, FIS-B
  weather, optional moving map.

## Process
- Semver from V0.1.0; one commit per version, tagged `vX.Y.Z`; no commit, tag
  or push without Mike's go-ahead; tests pass before commit.
- Code review (full audit) before the v0.1.0 tag; fix every finding.
- Commit message ends "Generated with assistance from Claude Code" only; no
  Co-Authored-By trailer (project CLAUDE.md overrides the default).
