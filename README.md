# MMM-stx

MagicMirror² module that shows live ADS-B traffic from a
[Stratux](https://github.com/stratux/stratux) receiver as a flight list.

Version: V0.2.1 · License: MIT · Node >= 20.17

| Flight | Alt ft | Spd kt | TRK | VS ft/min | Dist nm | BRG |
|---|---|---|---|---|---|---|
| TST442 | 807 | 131 | 047° | ▼ 704 | 3.7 | 090° |
| TST160 | 8100 | 249 | 143° | – | 8.1 | 354° |

- **TRK**: track, the direction the aircraft is moving over the ground, in
  degrees true (000° = north, 090° = east). It is not where the aircraft is
  relative to you.
- **BRG**: bearing, the direction from you to the aircraft, in degrees true
  (not magnetic: a compass reads differently by the local variation). Look
  this way to see it. It is measured from the Stratux GPS position, or from
  `homeLat`/`homeLng` while there is no GPS fix. With neither, BRG and Dist
  show `--` (or "no position" for aircraft without a position) and the
  footer says "no reference".
- **Dist**: distance from the same reference point, straight line (great circle).

## Columns

Which columns show, and in what order, is set by `columns`. Use
`hideColumns` to drop some without rewriting the whole list. Both use the
IDs below, which differ from the on-screen headings.

| ID | Heading | Meaning | Shown by default |
|---|---|---|---|
| `callsign` | Flight | Callsign, else registration, else ICAO hex | yes |
| `alt` | Alt ft | Altitude (`altitudeUnit`) | yes |
| `speed` | Spd kt | Ground speed (`speedUnit`) | yes |
| `track` | TRK | Direction of travel, degrees true | yes |
| `vs` | VS ft/min | Climb or descent rate | yes |
| `dist` | Dist nm | Distance from you (`distanceUnit`) | yes |
| `bearing` | BRG | Direction from you to the aircraft, degrees true | yes |
| `squawk` | Sqk | Transponder code | no |
| `reg` | Reg | Registration | no |
| `icao` | ICAO | ICAO hex address | no |

```js
config: {
  host: "192.168.0.50",
  hideColumns: ["vs", "bearing"],               // hide two of the defaults
  // columns: ["callsign", "alt", "dist", "squawk"],  // or choose and order them
}
```

`hideColumns` is read at startup: edit `config.js` and restart MagicMirror.

## Install

Run on the machine that runs MagicMirror:

```
cd ~/MagicMirror/modules
git clone https://github.com/maccampb/mmm-stx.git MMM-stx
cd MMM-stx
npm install
```

The folder must be named `MMM-stx` (case-sensitive). Restart MagicMirror.

## Minimal config

```js
{
  module: "MMM-stx",
  position: "top_right",
  header: "ADSB Traffic",
  config: {
    host: "192.168.0.50",   // Stratux hostname or IP (required)
    homeLat: 45.00,         // optional: used only while Stratux has no GPS fix
    homeLng: -75.00,
  }
}
```

`position` is MagicMirror's standard setting and sits outside `config`
(see the "Positioning" section of the user guide). See
[docs/USER_GUIDE.md](docs/USER_GUIDE.md) for all options and
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how it works.

## Develop

```
npm install
npm test                       # unit + integration tests, no network needed
node test/mock-stratux.js 8080 # fake Stratux replaying the synthetic fixtures
tools/capture.sh <stratux-ip>  # capture real data (read-only requests)
node tools/make-fixtures.js     # regenerate the synthetic test fixtures
```
