/**
 * MMM-stx V0.2.1 - configuration defaults and validation.
 */
"use strict";

const { ALT_UNITS, SPEED_UNITS, DIST_UNITS, DEFAULT_UNITS } = require("./units");

const COLUMN_IDS = ["callsign", "alt", "speed", "track", "vs", "dist", "bearing", "squawk", "reg", "icao"];

const DEFAULTS = {
  host: "",
  port: 80,
  maxAircraft: 5,
  maxRange: null,
  minAlt: null,
  maxAlt: null,
  hideOnGround: true,
  staleSeconds: 120,
  dimAfterSeconds: 15,
  updateIntervalMs: 1000,
  homeLat: null,
  homeLng: null,
  columns: ["callsign", "alt", "speed", "track", "vs", "dist", "bearing"],
  hideColumns: [],
  altitudeUnit: DEFAULT_UNITS.altitudeUnit,
  speedUnit: DEFAULT_UNITS.speedUnit,
  distanceUnit: DEFAULT_UNITS.distanceUnit,
  hysteresisSeconds: 5,
  livenessSeconds: 10,
};

const HOST_RE = /^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$/;

/**
 * Pick a numeric option within bounds, else fall back with a warning.
 * @param {object} raw User config.
 * @param {string} key Option name.
 * @param {number} min Minimum allowed (inclusive).
 * @param {number} max Maximum allowed (inclusive).
 * @param {string[]} warnings Collector for warning messages.
 * @returns {number} Valid value or the default.
 */
function boundedNumber(raw, key, min, max, warnings) {
  const v = raw[key];
  if (v === undefined) return DEFAULTS[key];
  if (typeof v === "number" && Number.isFinite(v) && v >= min && v <= max) return v;
  warnings.push(`${key}: invalid value ${JSON.stringify(v)}, using ${DEFAULTS[key]}`);
  return DEFAULTS[key];
}

/**
 * Pick an optional numeric filter (null = off).
 * @param {object} raw User config.
 * @param {string} key Option name.
 * @param {string[]} warnings Collector for warning messages.
 * @returns {number|null} Valid finite number or null.
 */
function optionalNumber(raw, key, warnings) {
  const v = raw[key];
  if (v === undefined || v === null) return null;
  if (typeof v === "number" && Number.isFinite(v)) return v;
  warnings.push(`${key}: invalid value ${JSON.stringify(v)}, ignoring`);
  return null;
}

/**
 * Pick a unit option from a table of allowed units.
 * @param {object} raw User config.
 * @param {string} key Option name.
 * @param {object} table Allowed units (keys).
 * @param {string[]} warnings Collector for warning messages.
 * @returns {string} Valid unit or the default.
 */
function unitOption(raw, key, table, warnings) {
  const v = raw[key];
  if (v === undefined) return DEFAULTS[key];
  if (typeof v === "string" && Object.prototype.hasOwnProperty.call(table, v)) return v;
  warnings.push(`${key}: invalid unit ${JSON.stringify(v)}, using "${DEFAULTS[key]}"`);
  return DEFAULTS[key];
}

/**
 * Validate and normalise module config.
 * @param {object} raw Config as received from the browser module.
 * @returns {{config: object, warnings: string[], errors: string[]}}
 *   errors non-empty means the module must not connect.
 */
function validateConfig(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const warnings = [];
  const errors = [];
  const cfg = { ...DEFAULTS };

  for (const key of Object.keys(src)) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, key)) warnings.push(`${key}: unknown option, ignoring`);
  }
  if (typeof src.host === "string" && src.host.includes("://")) {
    errors.push("host: give a hostname or IP address, not a URL (no http://)");
  } else if (typeof src.host === "string" && src.host.includes(":")) {
    errors.push("host: IPv6 addresses and `host:port` are not supported; give a hostname or IPv4 address and use `port`");
  } else if (typeof src.host !== "string" || !HOST_RE.test(src.host)) {
    errors.push("host: set `host` to the Stratux hostname or IP address");
  } else {
    cfg.host = src.host;
  }
  if (src.port !== undefined && !(Number.isInteger(src.port) && src.port >= 1 && src.port <= 65535)) {
    errors.push("port: must be an integer 1-65535");
  } else if (src.port !== undefined) {
    cfg.port = src.port;
  }

  cfg.maxAircraft = Math.floor(boundedNumber(src, "maxAircraft", 1, 200, warnings));
  cfg.staleSeconds = boundedNumber(src, "staleSeconds", 1, 3600, warnings);
  cfg.dimAfterSeconds = boundedNumber(src, "dimAfterSeconds", 1, 3600, warnings);
  if (cfg.dimAfterSeconds > cfg.staleSeconds) cfg.dimAfterSeconds = cfg.staleSeconds;
  cfg.updateIntervalMs = boundedNumber(src, "updateIntervalMs", 250, 60000, warnings);
  cfg.hysteresisSeconds = boundedNumber(src, "hysteresisSeconds", 0, 600, warnings);
  cfg.livenessSeconds = boundedNumber(src, "livenessSeconds", 2, 600, warnings);
  cfg.maxRange = optionalNumber(src, "maxRange", warnings);
  if (cfg.maxRange !== null && cfg.maxRange <= 0) {
    warnings.push("maxRange: must be greater than 0; ignoring");
    cfg.maxRange = null;
  }
  cfg.minAlt = optionalNumber(src, "minAlt", warnings);
  cfg.maxAlt = optionalNumber(src, "maxAlt", warnings);
  if (cfg.minAlt !== null && cfg.maxAlt !== null && cfg.minAlt > cfg.maxAlt) {
    warnings.push("minAlt is greater than maxAlt: no aircraft can match; ignoring both");
    cfg.minAlt = null;
    cfg.maxAlt = null;
  }
  if (src.hideOnGround === undefined || typeof src.hideOnGround === "boolean") {
    cfg.hideOnGround = src.hideOnGround === undefined ? DEFAULTS.hideOnGround : src.hideOnGround;
  } else {
    warnings.push(`hideOnGround: must be true or false, got ${JSON.stringify(src.hideOnGround)}; using ${DEFAULTS.hideOnGround}`);
  }

  cfg.altitudeUnit = unitOption(src, "altitudeUnit", ALT_UNITS, warnings);
  cfg.speedUnit = unitOption(src, "speedUnit", SPEED_UNITS, warnings);
  cfg.distanceUnit = unitOption(src, "distanceUnit", DIST_UNITS, warnings);

  const lat = src.homeLat;
  const lng = src.homeLng;
  const latOk = typeof lat === "number" && Math.abs(lat) <= 90;
  const lngOk = typeof lng === "number" && Math.abs(lng) <= 180;
  if (latOk && lngOk) {
    cfg.homeLat = lat;
    cfg.homeLng = lng;
  } else if ((lat !== undefined && lat !== null) || (lng !== undefined && lng !== null)) {
    warnings.push("homeLat/homeLng: both must be valid numbers; ignoring fixed home position");
  }

  if (src.columns !== undefined) {
    const ok = Array.isArray(src.columns) && src.columns.length > 0 &&
      src.columns.every((c) => COLUMN_IDS.includes(c));
    if (ok) cfg.columns = [...src.columns];
    else warnings.push(`columns: must be a non-empty list of ${COLUMN_IDS.join(", ")}; using defaults`);
  }

  // hideColumns removes columns from the list above (applied at startup).
  if (src.hideColumns !== undefined) {
    const list = src.hideColumns;
    if (!Array.isArray(list) || !list.every((c) => COLUMN_IDS.includes(c))) {
      warnings.push(`hideColumns: must be a list of ${COLUMN_IDS.join(", ")}; ignoring`);
    } else {
      const kept = cfg.columns.filter((c) => !list.includes(c));
      if (kept.length === 0) {
        warnings.push("hideColumns: would hide every column; ignoring");
      } else {
        cfg.columns = kept;
        cfg.hideColumns = [...list];
      }
    }
  }
  return { config: cfg, warnings, errors };
}

module.exports = { DEFAULTS, COLUMN_IDS, validateConfig };
