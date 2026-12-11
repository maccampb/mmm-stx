/**
 * MMM-stx V0.2.1 - turn targets into filtered, sorted, display-ready rows.
 */
"use strict";

const geo = require("./geo");
const u = require("./units");

const VS_THRESHOLD_FPM = 100;
const NA = "--";
/** Shown for distance and bearing of aircraft heard without a position (Mode-S only). */
const NO_POSITION = "no position";
/** Filter edges widen by this much for aircraft already shown (no flicker). */
const RANGE_HYSTERESIS = 1.05;
const ALT_HYSTERESIS_FT = 100;

/**
 * Column header labels for the configured units.
 * @param {object} cfg Validated config.
 * @returns {Object<string,string>} Label per column id.
 */
function labels(cfg) {
  const vsUnit = cfg.altitudeUnit === "m" ? "m/s" : "ft/min";
  return {
    callsign: "Flight",
    alt: `Alt ${cfg.altitudeUnit}`,
    speed: `Spd ${cfg.speedUnit}`,
    track: "TRK",
    vs: `VS ${vsUnit}`,
    dist: `Dist ${cfg.distanceUnit}`,
    bearing: "BRG",
    squawk: "Sqk",
    reg: "Reg",
    icao: "ICAO",
  };
}

/**
 * Format an angle as zero-padded whole degrees.
 * @param {number|null} deg Angle in degrees.
 * @returns {string} e.g. "054°", or "--".
 */
function fmtAngle(deg) {
  if (deg === null) return NA;
  return `${String(((Math.round(deg) % 360) + 360) % 360).padStart(3, "0")}°`;
}

/**
 * Format a vertical speed with a trend arrow.
 * @param {number|null} fpm Vertical speed in ft/min.
 * @param {string} altUnit Altitude unit, "ft" or "m".
 * @returns {string} e.g. "▲ 704" or "–".
 */
function fmtVs(fpm, altUnit) {
  if (fpm === null) return NA;
  if (Math.abs(fpm) < VS_THRESHOLD_FPM) return "–";
  const v = Math.abs(u.vsFromFpm(fpm, altUnit));
  const txt = altUnit === "m" ? v.toFixed(1) : String(Math.round(v));
  return `${fpm > 0 ? "▲" : "▼"} ${txt}`;
}

/**
 * Format a distance with one decimal under 10 units.
 * @param {number|null} metres Distance in metres.
 * @param {string} unit Distance unit.
 * @returns {string} Formatted value or "--".
 */
function fmtDist(metres, unit) {
  if (metres === null) return NA;
  const v = u.distFromM(metres, unit);
  return v < 9.95 ? v.toFixed(1) : String(Math.round(v));
}

/**
 * Build the display payload. Aircraft without a valid position are listed
 * too (after those with one) with "no position" for distance and bearing;
 * range filters cannot apply to them.
 * @param {object[]} targets Targets from TargetTable.list().
 * @param {{source: string, lat: number|null, lng: number|null}} ref Reference point.
 * @param {object} cfg Validated config.
 * @param {Set<string>} [held] Hex ids that passed the filters last time:
 *   they stay in until they are clearly outside (range +5%, altitude +-100 ft).
 * @returns {{columns: {id: string, label: string}[], rows: object[], total: number, passed: Set<string>}}
 *   `total` is the matching count before `maxAircraft` truncation; `passed`
 *   is the set to hand back as `held` next time.
 */
function buildRows(targets, ref, cfg, held = new Set()) {
  const hasRef = ref.source !== "none";
  const maxRangeM = cfg.maxRange === null ? null : u.distToM(cfg.maxRange, cfg.distanceUnit);
  const minAltFt = cfg.minAlt === null ? null : u.altToFt(cfg.minAlt, cfg.altitudeUnit);
  const maxAltFt = cfg.maxAlt === null ? null : u.altToFt(cfg.maxAlt, cfg.altitudeUnit);

  const items = [];
  for (const t of targets) {
    if (cfg.hideOnGround && t.onGround) continue;
    const isHeld = held.has(t.hex);
    const altMargin = isHeld ? ALT_HYSTERESIS_FT : 0;
    if ((minAltFt !== null || maxAltFt !== null) && t.alt === null) continue;
    if (minAltFt !== null && t.alt < minAltFt - altMargin) continue;
    if (maxAltFt !== null && t.alt > maxAltFt + altMargin) continue;
    let distM = null;
    let brg = null;
    if (hasRef && t.positionValid) {
      distM = geo.distanceM(ref.lat, ref.lng, t.lat, t.lng);
      brg = geo.bearingDeg(ref.lat, ref.lng, t.lat, t.lng);
      if (maxRangeM !== null && distM > maxRangeM * (isHeld ? RANGE_HYSTERESIS : 1)) continue;
    }
    items.push({ t, distM, brg });
  }
  items.sort((a, b) => {
    if (a.distM !== b.distM) {
      if (a.distM === null) return 1;
      if (b.distM === null) return -1;
      return a.distM - b.distM;
    }
    return a.t.hex < b.t.hex ? -1 : 1;
  });

  const rows = items.slice(0, cfg.maxAircraft).map(({ t, distM, brg }) => ({
    id: t.hex,
    extrapolated: t.extrapolated,
    noPosition: !t.positionValid,
    dim: t.posAgeS > cfg.dimAfterSeconds,
    cells: {
      callsign: t.tail || t.reg || t.hex,
      alt: t.alt === null ? NA : String(Math.round(u.altFromFt(t.alt, cfg.altitudeUnit))),
      speed: t.speed === null ? NA : String(Math.round(u.speedFromKt(t.speed, cfg.speedUnit))),
      track: fmtAngle(t.track),
      vs: fmtVs(t.vvel, cfg.altitudeUnit),
      dist: t.positionValid ? fmtDist(distM, cfg.distanceUnit) : NO_POSITION,
      bearing: t.positionValid ? fmtAngle(brg) : NO_POSITION,
      squawk: t.squawk || NA,
      reg: t.reg || NA,
      icao: t.hex,
    },
  }));

  const all = labels(cfg);
  return {
    columns: cfg.columns.map((id) => ({ id, label: all[id] })),
    rows,
    total: items.length,
    passed: new Set(items.map(({ t }) => t.hex)),
  };
}

module.exports = { buildRows, labels };
