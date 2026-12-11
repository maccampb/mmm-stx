# MMM-stx user guide

Version: V0.2.1

## What it does

Connects to your Stratux over the LAN, and lists aircraft it is hearing,
nearest first, updating about once a second. The browser never talks to the
Stratux directly: MagicMirror's `node_helper` holds the connection.

## Requirements

- Stratux reachable from the MagicMirror host (tested: Stratux 0.5.0 only; see "Stratux version").
- Node >= 20.17 on the MagicMirror host.
- Stratux GPS fix for distance/bearing, or a fixed `homeLat`/`homeLng`.

## Positioning

Screen position is MagicMirror's standard `position` setting. It goes beside
`module`, **outside** the inner `config` block; MMM-stx has no position option
of its own.

```js
{
  module: "MMM-stx",
  position: "top_right",   // where on the screen
  header: "ADSB Traffic", // optional; default title is "ADSB Traffic", "" hides it
  config: {
    host: "192.168.0.50",
    // MMM-stx options (below) go here
  }
}
```

Regions: `top_bar`, `top_left`, `top_center`, `top_right`, `upper_third`,
`middle_center`, `lower_third`, `bottom_left`, `bottom_center`,
`bottom_right`, `bottom_bar`, `fullscreen_above`, `fullscreen_below`.
The title above the list is the module's `header`; if you leave it out the
module shows "ADSB Traffic", and `header: ""` hides it. MagicMirror also accepts `classes` (extra CSS classes), `hiddenOnStartup` and
`disabled` on the module entry.

Text alignment follows the region (right-aligned in `top_right`, for
example). To adjust the table's alignment or size, add rules for the `.stx-*`
classes (see `MMM-stx.css`) to `~/MagicMirror/css/custom.css`.

## Options

| Option | Default | Meaning |
|---|---|---|
| `host` | (required) | Stratux hostname or IP. Hostname/IP only, no URL. |
| `port` | `80` | Stratux web port. |
| `maxAircraft` | `5` | Rows shown (1-200). |
| `maxRange` | `null` | Hide aircraft farther than this, in `distanceUnit`. |
| `minAlt` / `maxAlt` | `null` | Altitude window, in `altitudeUnit`. |
| `hideOnGround` | `true` | Hide aircraft reporting on-ground. |
| `staleSeconds` | `120` | Hide a flight when its position has not been refreshed for this long. |
| `dimAfterSeconds` | `15` | Dim a row when its position is this old (never more than `staleSeconds`). |
| `updateIntervalMs` | `1000` | Screen refresh period (250-60000). |
| `homeLat` / `homeLng` | `null` | Fixed position, used **only** while Stratux GPS is unavailable. |
| `hysteresisSeconds` | `5` | A GPS/home switch must persist this long (stops flapping). |
| `livenessSeconds` | `10` | No `/situation` data for this long resets the connection. |
| `columns` | callsign, alt, speed, track, vs, dist, bearing | Any of `callsign alt speed track vs dist bearing squawk reg icao`; sets which columns show and their order. |
| `hideColumns` | `[]` | Columns to hide, removed from `columns`. e.g. `["vs", "bearing"]`. Read at startup: edit `config.js` and restart MagicMirror (or reboot) to change it. Ignored with a warning if it would hide every column. |
| `altitudeUnit` | `"ft"` | `"ft"` or `"m"`. Also sets vertical speed (`ft/min` or `m/s`) and `minAlt`/`maxAlt`. |
| `speedUnit` | `"kt"` | `"kt"`, `"kmh"` or `"mph"`. |
| `distanceUnit` | `"nm"` | `"nm"`, `"km"` or `"mi"`. Also sets `maxRange`. |

Invalid values log a warning in the MagicMirror console and fall back to the
default. A missing or invalid `host`/`port` shows a red config message.

## Reading the list

- **Flight**: callsign, else registration, else ICAO hex.
- **TRK**: track, the direction the aircraft is moving over the ground, in
  degrees true (000° = north, 090° = east). Reported by the aircraft via
  Stratux. Shown as `--` when Stratux has not received it: an aircraft with
  no position and no valid speed, or one with no valid speed and a track of
  exactly 0 (Stratux's "never received" value). An aircraft with a valid
  speed always shows its track, including a real `000°`. Vertical speed
  follows the same rule.
- **BRG**: bearing, the direction from you to the aircraft, in degrees true,
  calculated by the module from the reference point (see the footer: GPS or
  home position). TRK says where it is heading; BRG says where to look.
  Degrees true, not magnetic: a magnetic compass reads differently by the
  local variation. With no reference point, aircraft that have a position
  show `--`; aircraft without a position show "no position" (see below).
- **Dist**: straight-line (great-circle) distance from the same reference
  point. Same `--` / "no position" rules as BRG.
- **VS**: ▲ climbing / ▼ descending (0-100 ft/min shows "–").
- **Dim row**: no fresh position for `dimAfterSeconds` (faded to 45%), or the
  position is extrapolated (faded to 60%).
- **Sticky flights**: once listed, a flight stays until its position is
  `staleSeconds` old. Messages without a position do not remove it (it keeps
  its last known position). Range and altitude limits have a small margin for
  flights already shown (+5% range, +/-100 ft), so a flight on the edge does
  not flicker in and out.
- **Footer**: `shown/matching aircraft · from GPS|from home|no reference · Stratux IP: host[:port]`.
  The last item is the Stratux address in use (port shown unless 80). The
  middle item is where distance and bearing are measured from: the Stratux
  GPS, the fixed `homeLat`/`homeLng`, or "no reference" (no GPS and no home
  position: distances show `--` and `maxRange` is not applied).
- "Stratux offline": no connection; the module retries with backoff
  (1 s doubling to 30 s) and clears the list.

Aircraft heard without a position (Mode-S only) are listed after the ones with
a position, showing "no position" across the distance and bearing columns.
Their altitude, speed and track are still shown when Stratux has them.
When Stratux has heard nothing but an identifier, it reports zeros; those are
shown as `--` (an altitude of exactly 0, with no position and no valid speed,
is treated as "not received").
`maxRange` cannot apply to them (their position is unknown); altitude limits,
`hideOnGround`, `staleSeconds` and `maxAircraft` do. When `minAlt` or `maxAlt`
is set, an aircraft whose altitude is unknown (`--`) is hidden, because it
cannot be tested against the limit.

## Stratux version

Verified against Stratux **0.5.0** only. On each connect the module reads
`/getStatus` once and logs `Stratux version X`; a different version logs a
`WARNING` (the module may still work). If a stream keeps sending messages
without the fields the module expects, an amber line appears under the list:
"Unrecognised Stratux data (traffic) - see log; check Stratux version", and
the log says which stream. That usually means a Stratux version with a
different data format; a capture (`tools/capture.sh`) helps adapt the parser. A capture contains your GPS position and the aircraft around you: remove or replace both before you post one anywhere public.

## Security

The Stratux address is taken from the page that loads the module, so anyone
who can reach MagicMirror's web port can change where the module connects.
Keep `ipWhitelist` in MagicMirror's `config.js` limited to your own devices
(the default is localhost only), and do not expose the port to the internet.

## Troubleshooting

- *Config message*: set `host` (a hostname or IPv4 address; IPv6 and
  `host:port` are not accepted, use `port`).
- *Unknown option warning in the log*: a misspelt option name (for example
  `maxAircaft`) is ignored; check the spelling against the options table.
- *Sqk column shows `--`*: Stratux has not received a squawk for that aircraft.
- *Stratux offline*: check the host from the MagicMirror machine
  (`curl http://<host>/getStatus`).
- *"from home" when GPS should work*: check Stratux GPS status page.
- *"No aircraft" while the Stratux Traffic page lists aircraft*: the module
  reconnects `/traffic` by itself after 60 s of silence if Stratux reports
  tracked targets; the log shows `traffic: no data for N s while Stratux
  tracks M targets, reconnecting`. If it keeps happening, check the network
  between the Pi and the Stratux.
- MagicMirror logs are prefixed `[MMM-stx]`. Under pm2 they are in
  `~/.pm2/logs/<name>-out.log` and `<name>-error.log` (`pm2 ls` shows the
  name): `grep -i MMM-stx ~/.pm2/logs/*.log | tail -100`. Socket closes are
  logged as `traffic: closed (code N)` / `situation: closed (code N)`.
- Only one Stratux connection per MagicMirror: with several MMM-stx
  instances the most recent config wins.

## Updating

```
cd ~/MagicMirror/modules/MMM-stx && git pull && npm install
```
then restart MagicMirror.
