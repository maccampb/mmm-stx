/**
 * MMM-stx V0.2.1 - parse Stratux WebSocket messages.
 *
 * Field names and units were verified against a live Stratux 0.5.0 capture
 * (see SCOPE.md): Alt ft, Speed kt, Vvel ft/min, Track degrees, Age seconds.
 */
"use strict";

/**
 * Return a value only if it is a finite number.
 * @param {*} v Candidate.
 * @returns {number|null} The number or null.
 */
function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/**
 * Clean an over-the-air text field: printable ASCII only, trimmed, bounded.
 * @param {*} v Candidate string.
 * @param {number} [max] Maximum length.
 * @returns {string} Safe text, possibly empty.
 */
function cleanText(v, max = 12) {
  if (typeof v !== "string") return "";
  return v.replace(/[^\x20-\x7E]/g, "").slice(0, max).trim();
}

/**
 * Safe JSON.parse.
 * @param {string|Buffer} raw Message payload.
 * @returns {object|null} Parsed object or null if not a JSON object.
 */
function parseJson(raw) {
  try {
    const o = JSON.parse(String(raw));
    return o && typeof o === "object" && !Array.isArray(o) ? o : null;
  } catch {
    return null;
  }
}

/** Fields a /traffic message must carry (numbers unless noted) to be "recognised". */
const TRAFFIC_NUMBERS = ["Lat", "Lng", "Alt", "Speed", "Track", "Age"];
/** Fields a /situation message must carry as numbers to be "recognised". */
const SITUATION_NUMBERS = ["GPSFixQuality", "GPSLatitude", "GPSLongitude"];

/**
 * Check that an object has all the named fields as finite numbers.
 * @param {object} o Parsed message.
 * @param {string[]} keys Field names.
 * @returns {boolean} True if every field is a finite number.
 */
function hasNumbers(o, keys) {
  return keys.every((k) => num(o[k]) !== null);
}

/**
 * Parse one /traffic message into a normalised target.
 * @param {string|Buffer} raw One WebSocket message.
 * @returns {object|null} Target, or null if malformed. `recognised` is true
 *   when the message has the expected field set (see TRAFFIC_NUMBERS); it is
 *   how the service notices a Stratux data format it does not understand.
 */
function parseTraffic(raw) {
  const o = parseJson(raw);
  if (!o) return null;
  const icao = o.Icao_addr;
  if (!Number.isInteger(icao) || icao < 0 || icao > 0xffffff) return null;
  const lat = num(o.Lat);
  const lng = num(o.Lng);
  const hasPos = o.Position_valid === true && lat !== null && lng !== null &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  // Squawk 0 is Stratux's "never received", not the code 0000.
  const squawk = num(o.Squawk);
  // Stratux reports 0 for "never received". With no position and no valid
  // speed, track and vertical speed (from the same velocity message) and an
  // altitude of exactly 0 are those defaults, not real values.
  const noData = !hasPos && o.Speed_valid !== true;
  // Track and vertical speed come from the velocity message, as does speed.
  // Without a valid speed, a value of exactly 0 is the "never received" default.
  const neverReceived = (v) => noData || (o.Speed_valid !== true && v === 0);
  return {
    icao,
    hex: icao.toString(16).toUpperCase().padStart(6, "0"),
    tail: cleanText(o.Tail),
    reg: cleanText(o.Reg),
    positionValid: hasPos,
    lat: hasPos ? lat : null,
    lng: hasPos ? lng : null,
    alt: noData && o.Alt === 0 ? null : num(o.Alt),
    speed: o.Speed_valid === true ? num(o.Speed) : null,
    track: neverReceived(o.Track) ? null : num(o.Track),
    vvel: neverReceived(o.Vvel) ? null : num(o.Vvel),
    onGround: o.OnGround === true,
    squawk: squawk !== null && squawk >= 1 && squawk <= 7777 ? String(Math.trunc(squawk)).padStart(4, "0") : null,
    age: Math.max(0, num(o.Age) ?? 0),
    extrapolated: o.ExtrapolatedPosition === true,
    recognised: typeof o.Position_valid === "boolean" && hasNumbers(o, TRAFFIC_NUMBERS),
  };
}

/**
 * Parse one /situation message into an ownship GPS state.
 * @param {string|Buffer} raw One WebSocket message.
 * @returns {{valid: boolean, lat: number|null, lng: number|null, recognised: boolean}|null}
 *   null if malformed. valid means a usable GPS fix; recognised means the
 *   expected field set is present.
 */
function parseSituation(raw) {
  const o = parseJson(raw);
  if (!o) return null;
  const lat = num(o.GPSLatitude);
  const lng = num(o.GPSLongitude);
  const fix = num(o.GPSFixQuality);
  const valid = fix !== null && fix > 0 && lat !== null && lng !== null &&
    Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
  return { valid, lat: valid ? lat : null, lng: valid ? lng : null, recognised: hasNumbers(o, SITUATION_NUMBERS) };
}

module.exports = { parseTraffic, parseSituation, cleanText };
