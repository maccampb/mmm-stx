/**
 * MMM-stx V0.2.1 - unit conversion.
 *
 * Stratux native units: altitude ft, speed kt, vertical speed ft/min,
 * distance metres. Everything inside lib/ stays native; conversion happens
 * only when filtering and formatting for display.
 */
"use strict";

const M_PER_FT = 0.3048;

/** Metres per one unit of each altitude unit. */
const ALT_UNITS = { ft: M_PER_FT, m: 1 };
/** Knots per one unit of each speed unit. */
const SPEED_UNITS = { kt: 1, kmh: 1 / 1.852, mph: 1.609344 / 1.852 };
/** Metres per one unit of each distance unit. */
const DIST_UNITS = { nm: 1852, km: 1000, mi: 1609.344 };

const DEFAULT_UNITS = { altitudeUnit: "ft", speedUnit: "kt", distanceUnit: "nm" };

/**
 * Convert feet to the configured altitude unit.
 * @param {number} ft Altitude in feet.
 * @param {string} unit "ft" or "m".
 * @returns {number} Altitude in `unit`.
 */
function altFromFt(ft, unit) {
  return (ft * M_PER_FT) / ALT_UNITS[unit];
}

/**
 * Convert a configured altitude value back to feet.
 * @param {number} value Altitude in `unit`.
 * @param {string} unit "ft" or "m".
 * @returns {number} Altitude in feet.
 */
function altToFt(value, unit) {
  return (value * ALT_UNITS[unit]) / M_PER_FT;
}

/**
 * Convert vertical speed from ft/min to ft/min (altitude unit "ft") or m/s.
 * @param {number} fpm Vertical speed in ft/min.
 * @param {string} unit Altitude unit, "ft" or "m".
 * @returns {number} Vertical speed in ft/min or m/s.
 */
function vsFromFpm(fpm, unit) {
  return unit === "m" ? (fpm * M_PER_FT) / 60 : fpm;
}

/**
 * Convert knots to the configured speed unit.
 * @param {number} kt Speed in knots.
 * @param {string} unit "kt", "kmh" or "mph".
 * @returns {number} Speed in `unit`.
 */
function speedFromKt(kt, unit) {
  return kt / SPEED_UNITS[unit];
}

/**
 * Convert metres to the configured distance unit.
 * @param {number} m Distance in metres.
 * @param {string} unit "nm", "km" or "mi".
 * @returns {number} Distance in `unit`.
 */
function distFromM(m, unit) {
  return m / DIST_UNITS[unit];
}

/**
 * Convert a configured distance value back to metres.
 * @param {number} value Distance in `unit`.
 * @param {string} unit "nm", "km" or "mi".
 * @returns {number} Distance in metres.
 */
function distToM(value, unit) {
  return value * DIST_UNITS[unit];
}

module.exports = {
  ALT_UNITS, SPEED_UNITS, DIST_UNITS, DEFAULT_UNITS,
  altFromFt, altToFt, vsFromFpm, speedFromKt, distFromM, distToM,
};
