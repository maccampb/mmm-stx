# Changelog

## V0.2.1 - 2026-12-11

- Why: the mirror showed "No aircraft 0/0" for about 6.5 hours while
  `/situation` kept flowing and Stratux tracked 9 targets; the log showed no
  errors or reconnects, and a MagicMirror restart fixed it. Most likely the
  `/traffic` WebSocket stayed open but stopped delivering (inferred, not
  observed; the new reconnect log line will confirm it if it recurs).
- `/traffic` stall check (`lib/service.js` `checkTrafficStall`): after 60 s of
  `/traffic` silence with `/situation` open, GET `/getStatus`; if
  `ES_traffic_targets_tracking + UAT_traffic_targets_tracking` > 0, terminate
  `/traffic` only and let it reconnect, with a log line. At most one check per
  60 s; failures are logged only. An empty sky does not cause reconnects.
- Stall backoff: each stall reconnect that brings no traffic doubles the wait
  (60 s up to 32 min); the first `/traffic` message resets it. Guards against
  a reconnect loop if Stratux counts targets it never sends.
- A stall check still pending after 60 s is abandoned, so a hung `/getStatus`
  cannot switch the check off.
- `lib/http.js` `fetchJson`: overall deadline in addition to the idle
  timeout (a server trickling bytes could hang it).
- A close of an established socket is now logged (`<stream>: closed (code
  N)`); previously only the following reconnect was visible. Failed connect
  attempts still log only their error.
- Tests: stall reconnect, empty sky, rate limit, flowing traffic, failed
  check, no fetcher / `/situation` down, close logging, stall backoff,
  abandoned check, `fetchJson` deadline (70 tests).
- Code review (medium) found the reconnect-loop and hung-check issues; both
  fixed above.
- Docs: architecture decision, user guide troubleshooting and pm2 log location.

## V0.2.0 - 2026-12-11

- Public release. The history starts here as a single commit; the entries
  below describe the earlier private versions (V0.1.0 to V0.1.2).
- Why: preparing the repository for public release.
- Test fixtures are now fully synthetic. `tools/make-fixtures.js` generates
  them deterministically: fictional ownship (45.00, -75.00), six fictional
  aircraft (ICAO `F0xxxx`, made-up registrations and callsigns), fictional
  date. A test regenerates them and fails on any difference.
- Removed `tools/sanitize.js` and its tests (captured data no longer feeds
  the fixtures). `tools/capture.sh` stays for private analysis; `captures/`
  is gitignored.
- Real registrations removed from test strings and the `lib/table.js` comment.
- README clones over HTTPS; SCOPE no longer names the author's host; guide
  warns that a capture contains your position.
- `SECURITY.md` added (how to report a vulnerability).

## V0.1.2 - 2026-12-10

- Why: the final full code review found stale-data and sanitizer issues
  after V0.1.1 shipped.
- Out-of-order messages: only a message more than 1 s older than the held
  data is treated as old, so the 10 ms jitter in `now - Age` on an
  extrapolated target no longer discards its newer positions; an old message
  now also keeps the newer altitude, speed, track, vertical speed, squawk and
  ground flag.
- Track and vertical speed show `--` when there is no valid speed and the
  value is exactly 0 (Stratux's "never received"), also for aircraft with a
  position.
- `cleanText` trims after truncating (no trailing space in a 12-character tail).
- Config: a `http://...` host gets a "not a URL" error; `config.hideColumns`
  is only set when the list was applied.
- `tools/sanitize.js`: longitude wraps at the antimeridian; dates, ownship
  altitude and geoid separation are shifted; the header states the residual
  risk of real aircraft identifiers.
- Docs: README "Columns" table; altitude limits hide unknown altitude; dim vs
  extrapolated fading.
- Tests: `monotonicNow`, out-of-order and extrapolated-jitter cases,
  `hideColumns` with `buildRows`, `randomShift` and `wrapLng`, `cleanText` max.

## V0.1.1 - 2026-12-10

- Flights are sticky: a message without a valid position no longer removes a
  flight; it keeps its last known position. Removal is now based on the age
  of the last good position (`staleSeconds`), not the last message.
- `staleSeconds` default 30 -> 120. New `dimAfterSeconds` (default 15) dims
  rows whose position is old.
- Range and altitude filters use hysteresis (+5% range, +/-100 ft) for
  flights already shown, so edge flights stop flickering.
- Track column header is `TRK`, left-aligned over its values like `BRG`.
- `maxAircraft` default 15 -> 5.
- Callsign is sticky: a known callsign is no longer replaced by the bare
  registration Stratux sometimes sends in `Tail` (row labels were flipping
  between e.g. `TST160` and `X-TS02`).
- Mode-S-only aircraft (heard without a position) are now listed, after the
  positioned ones, with "no position" for distance and bearing; altitude,
  speed and track still shown. Range filter does not apply to them.
- Stratux "never received" zeros (altitude 0, track 0, vertical speed 0 on an
  aircraft with no position and no valid speed) show as `--`.
- Title defaults to "ADSB Traffic" (override with `header`, `""` hides it).
- Footer: `N/M aircraft · from GPS|from home|no reference · Stratux IP: host[:port]`
  (port omitted when 80).
- Docs: new "Positioning" section (MagicMirror `position`, regions, custom.css).
- Stratux version check: logs `/getStatus` Version on connect, warns if it is
  not a tested version (0.5.0).
- Data-format check: warns on screen and in the log if a stream sends
  messages without the expected fields.
- 5 s connect/handshake timeout so an unreachable Stratux shows "offline"
  promptly instead of waiting for the OS timeout.
- Bearing column header is `BRG`; the last column sits flush right and the BRG title is left-aligned over its values.
- New `hideColumns` option removes columns from `columns` at startup.
- Docs: TRK, BRG and Dist definitions (true degrees); Security section
  (the Stratux address comes from the connecting page, keep `ipWhitelist`
  restricted).
- Code review fixes: squawk 0 ("never received") shows `--`, not `0000`;
  `npm test` runs only `test/*.test.js` (Node 20 ran the mock server as a
  test); a message without a position no longer overwrites newer altitude,
  speed or track with old values, and an older out-of-order position does not
  replace a newer one; config warns on `maxRange <= 0`, `minAlt > maxAlt` and
  unknown option names, and gives a specific error for IPv6 / `host:port`;
  WebSocket frames capped at 64 KiB and the Stratux version sanitised before
  logging; ages use a monotonic clock (NTP steps on a Pi); `tools/sanitize.js`
  uses a random, unstored offset (fixtures regenerated); tests added for the
  browser module, `fetchJson` limits and each fix.
- Why: flights were appearing and disappearing in the live view.

## V0.1.0 - 2026-12-10

First release.

- Flight list from Stratux `/traffic` and `/situation` WebSockets
  (`node_helper` + `lib/service.js`), nearest first.
- GPS reference from Stratux, fixed `homeLat/homeLng` only while GPS is
  unavailable, with hysteresis.
- Per-quantity units: `altitudeUnit` (ft/m), `speedUnit` (kt/kmh/mph),
  `distanceUnit` (nm/km/mi).
- Filters: `maxRange`, `minAlt`, `maxAlt`, `hideOnGround`, `maxAircraft`,
  `staleSeconds`.
- Reconnect with capped backoff; `/situation` liveness watchdog.
- `tools/capture.sh`, `tools/sanitize.js`, mock Stratux, sanitised fixtures.
- Tests (`node:test`) and docs (README, user guide, architecture).
- Why: show nearby traffic on a MagicMirror from a LAN Stratux.
