# MMM-stx architecture

Version: V0.2.1

```
Stratux ──ws /traffic───┐
        ──ws /situation─┤ lib/service.js (StratuxService)
                        │   parse → TargetTable ──┐
                        │   parse → ReferencePoint┤ buildRows (lib/rows.js)
                        └─ tick ──────────────────┘      │
node_helper.js ◄─ payload (display-ready rows) ◄─────────┘
      │ socket notification STX_DATA
MMM-stx.js (browser): builds DOM with textContent only
```

## Files

| File | Role |
|---|---|
| `MMM-stx.js`, `MMM-stx.css` | Browser module. Sends `STX_CONFIG`, renders `STX_DATA`. No logic. |
| `node_helper.js` | Validates config, owns one `StratuxService`, re-sends on browser reload. |
| `lib/service.js` | Sockets, reconnect, watchdog, periodic payload. Everything environmental injected (WebSocket class, clock, timers). |
| `lib/parse.js` | Normalises `/traffic` and `/situation` JSON; rejects malformed input; sanitises over-the-air text. |
| `lib/table.js` | Targets by ICAO; staleness from local receive time minus Stratux `Age`. |
| `lib/reference.js` | GPS-or-home reference point with hysteresis. |
| `lib/rows.js` | Filter, distance/bearing, unit conversion, sort, format. |
| `lib/geo.js`, `lib/units.js`, `lib/config.js` | Math, unit tables, config defaults and validation. |
| `tools/` | `capture.sh` (read-only capture from a real Stratux), `make-fixtures.js` (generates the synthetic fixtures). |
| `test/` | `node:test` suites, mock Stratux, synthetic fixtures. |

## Key decisions

- **Two sockets.** `/traffic` sends one message per target update (about 13/s
  for 6 targets); `/situation` carries ownship GPS and arrives several times a
  second, so it doubles as the link heartbeat. `/traffic` can legitimately be
  silent, so its silence alone is not treated as failure. Silent `/situation`
  for `livenessSeconds` terminates both sockets (catches half-open TCP).
- **`/traffic` stall check.** In the field the screen showed "No aircraft"
  for hours while `/situation` flowed and Stratux tracked 9 targets, with no
  errors or reconnects logged; a restart fixed it. Most likely `/traffic`
  stayed open but stopped delivering (inferred from the log, not observed
  directly; the reconnect log line below will confirm it next time). Stratux
  re-sends every tracked target (a capture showed one re-sent at Age 58 s),
  so "tracking > 0" with 60 s of `/traffic` silence should not happen on a
  healthy link. Now, after 60 s
  of `/traffic` silence with `/situation` open, the service GETs
  `/getStatus`; if `ES_traffic_targets_tracking + UAT_traffic_targets_tracking`
  is above 0 and `/traffic` is still silent, only `/traffic` is terminated and
  reconnects. At most one check per 60 s; a failed check is logged and changes
  nothing; a check still pending after 60 s is abandoned. If Stratux ever
  counts targets it does not send, each stall reconnect that brings no
  traffic doubles the wait (60 s up to 32 min), and the first `/traffic`
  message resets it. `fetchJson` has an overall deadline as well as an idle
  timeout. A close of an established socket is logged with its code.
- **Reconnect.** Per-stream, one timer at most (error and close both fire),
  backoff 1 s doubling to 30 s, reset on successful open. `stop()` clears all.
- **Reference point.** GPS from `/situation` is preferred; fixed
  `homeLat/homeLng` only while GPS is invalid or `/situation` is silent. First
  observation and any change away from "no reference" apply at once; other
  switches need `hysteresisSeconds`.
- **Own distance maths.** Distance/bearing are always computed locally
  (haversine) from the reference point, one code path. Verified to match
  Stratux's own `Distance` to 1 m.
- **Units.** Native (ft, kt, ft/min, m) internally; converted only for
  filters and display, per quantity.
- **Sticky targets.** `seenAt`/`posAt = local now − Age`, only ever moving
  forward; never compare Stratux timestamps to the local clock. A message
  without a valid position keeps the last known position. A flight is hidden
  when `posAt` is older than `staleSeconds` (never-positioned targets: last
  message), dimmed after `dimAfterSeconds`. Range/altitude filters use
  hysteresis for already-shown flights (`lib/rows.js`, `held` set kept in
  the service).
- **Safety.** Callsign/registration are printable ASCII, max 12 chars, and
  rendered with `textContent`. Host and port are validated and the URL is
  built by the module.
- **Display-ready payload.** All formatting happens in Node so it is covered
  by tests; the browser file only builds DOM.
- **Payload dedup.** An update is sent only when the JSON changed.

## Version and format checks

- `lib/service.js` fetches `/getStatus` (via `lib/http.js`, Node `http` only)
  each time `/situation` opens; logs the version and warns if it is not in
  `TESTED_STRATUX_VERSIONS`. Failure is logged, never fatal.
- Every `/traffic` and `/situation` message is counted as recognised (expected
  fields present with the right types) or not. 20 messages on a stream with
  none recognised sets `payload.warning` (shown in amber) and logs once;
  counters reset when the stream reconnects, and the warning clears as soon as
  a recognised message arrives.

## Stratux fields used (verified on Stratux 0.5.0)

`/traffic`: `Icao_addr`, `Tail`, `Reg`, `Position_valid`, `Lat`, `Lng`, `Alt`
(ft), `Speed` (kt, when `Speed_valid`), `Track`, `Vvel` (ft/min), `OnGround`,
`Squawk` (0 = never received), `Age` (s), `ExtrapolatedPosition`.
`/situation`: `GPSFixQuality`, `GPSLatitude`, `GPSLongitude`.

Deliberately ignored: `Distance`, `Bearing`, `BearingDist_valid`,
`DistanceEstimated*`, `Last_*` (device-uptime clock).

## Testing

`npm test` runs unit tests, service tests on a fake clock and fake sockets,
node_helper wiring tests (NodeHelper stubbed), and an end-to-end test with the
real `ws` client against `test/mock-stratux.js`, plus `fetchJson` limit tests
and browser-module tests (`getDom` run against a small DOM stub). Fixtures
are fully synthetic: `tools/make-fixtures.js` invents a fictional ownship
(45.00, -75.00), six fictional aircraft (ICAO addresses in the reserved
`F0xxxx` block, made-up registrations and callsigns) and a fictional date. A
test regenerates them and fails if the committed files differ, so captured
data cannot slip back in unnoticed.

## Security and robustness

- Aircraft text is sanitized (printable ASCII, 12 chars) and rendered with
  `textContent` only. The Stratux `Version` is sanitized before it is logged.
- WebSocket frames are capped at 64 KiB (`maxPayload`) and HTTP bodies at 1 MiB.
- The Stratux host/port come from the socket.io client that sends
  `STX_CONFIG`, so anyone who can reach MagicMirror's port can point the
  module at another host. Keep `ipWhitelist` restricted (see the user guide).
- Ages use a monotonic clock (`node_helper.js`), so an NTP step on a Pi
  without an RTC does not age every target at once.

## Not covered in v0.2.1

Behaviour of a real Stratux with no GPS fix (simulated only); rendering on the
Pi's Electron; UAT-specific handling; radar view (planned).
