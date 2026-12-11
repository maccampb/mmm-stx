/**
 * MMM-stx V0.2.0 - great-circle distance and bearing.
 */
"use strict";

const EARTH_RADIUS_M = 6371000;
const rad = (d) => (d * Math.PI) / 180;

/**
 * Haversine distance between two points.
 * @param {number} lat1 Start latitude, degrees.
 * @param {number} lng1 Start longitude, degrees.
 * @param {number} lat2 End latitude, degrees.
 * @param {number} lng2 End longitude, degrees.
 * @returns {number} Distance in metres.
 */
function distanceM(lat1, lng1, lat2, lng2) {
  const a =
    Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * Initial great-circle bearing from point 1 to point 2.
 * @param {number} lat1 Start latitude, degrees.
 * @param {number} lng1 Start longitude, degrees.
 * @param {number} lat2 End latitude, degrees.
 * @param {number} lng2 End longitude, degrees.
 * @returns {number} Bearing in degrees, 0 <= b < 360 (true north = 0).
 */
function bearingDeg(lat1, lng1, lat2, lng2) {
  const dLng = rad(lng2 - lng1);
  const y = Math.sin(dLng) * Math.cos(rad(lat2));
  const x =
    Math.cos(rad(lat1)) * Math.sin(rad(lat2)) -
    Math.sin(rad(lat1)) * Math.cos(rad(lat2)) * Math.cos(dLng);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

module.exports = { distanceM, bearingDeg };
