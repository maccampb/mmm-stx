#!/usr/bin/env node
/**
 * MMM-stx V0.1.2 - generate the synthetic test fixtures in test/fixtures.
 *
 * Usage: node tools/make-fixtures.js [out-dir]    (default: test/fixtures)
 *
 * Everything is invented and deterministic (no randomness, no captured data):
 * a fictional ownship at HOME, six fictional aircraft with ICAO addresses in
 * the reserved F0xxxx block, made-up registrations and callsigns, and a
 * fictional date. The message shape follows Stratux 0.5.0 so the parser,
 * table and rows code see realistic input. Re-running reproduces the files
 * byte for byte.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const HOME = { lat: 45.0, lng: -75.0 };
const EARTH_RADIUS_M = 6371000;
const NM = 1852;
const KT = 1852 / 3600;
const STEPS = 8;
const STEP_S = 3;
const BASE_MS = Date.parse("2030-01-01T12:00:00.000Z");

/**
 * Point reached from a start by travelling a distance on a bearing.
 * @param {{lat: number, lng: number}} p Start.
 * @param {number} brgDeg Bearing in degrees.
 * @param {number} distM Distance in metres.
 * @returns {{lat: number, lng: number}} End point.
 */
function dest(p, brgDeg, distM) {
  const rad = Math.PI / 180;
  const d = distM / EARTH_RADIUS_M;
  const b = brgDeg * rad;
  const la1 = p.lat * rad;
  const lo1 = p.lng * rad;
  const la2 = Math.asin(Math.sin(la1) * Math.cos(d) + Math.cos(la1) * Math.sin(d) * Math.cos(b));
  const lo2 = lo1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(la1), Math.cos(d) - Math.sin(la1) * Math.sin(la2));
  return { lat: la2 / rad, lng: lo2 / rad };
}

/**
 * Round to a number of decimals.
 * @param {number} v Value.
 * @param {number} n Decimals.
 * @returns {number} Rounded value.
 */
const round = (v, n) => Math.round(v * 10 ** n) / 10 ** n;

/**
 * Stratux-style relative time string ("0001-01-01T00:MM:SS.ssZ").
 * @param {number} sec Seconds since the notional Stratux start.
 * @returns {string} Time string.
 */
function rel(sec) {
  const m = Math.floor(sec / 60);
  return `0001-01-01T00:${String(m).padStart(2, "0")}:${(sec - m * 60).toFixed(2).padStart(5, "0")}Z`;
}

/**
 * The invented aircraft. `at` is the final position (distance in nm and
 * bearing from HOME); earlier messages sit back along the track. `posFrom`
 * is the first message index that carries a position (STEPS = never).
 * `ext` marks extrapolated messages, `age` is Stratux's Age per message.
 */
const AIRCRAFT = [
  { icao: 0xf00001, reg: "X-TS01", tail: "TST442", squawk: 4521, speed: 131, track: 47, vvel: -704,
    alt: [1143, 807], at: [3.7, 90], posFrom: 0, ext: "11111111", cat: 3,
    age: [22.3, 26.29, 29.3, 33.3, 38.3, 42.3, 46.3, 50.3] },
  { icao: 0xf00002, reg: "X-TS02", tail: "TST160", squawk: 3456, speed: 249, track: 143, vvel: 0,
    alt: [8097, 8100], at: [8.1, 354], posFrom: 0, ext: "11000000", cat: 0,
    age: [3.07, 5.84, 14.85, 0.48, 0.45, 0.64, 0.46, 0.44] },
  { icao: 0xf00003, reg: "X-TS03", tail: "TST305", squawk: 5643, speed: 263, track: 290, vvel: -64,
    alt: [7100, 7086], at: [14.2, 200], posFrom: 0, ext: "00000111", cat: 0,
    age: [0.13, 4.57, 0.12, 0.63, 0.47, 4.49, 7.49, 16.49] },
  { icao: 0xf00004, reg: "X-TS04", tail: "X-TS04", squawk: 0, speed: 212, track: 227, vvel: -768,
    alt: [6300, 5572], at: [21.5, 140], posFrom: 6, ext: "00000011", cat: 0,
    age: [4.35, 1.74, 3.68, 0.2, 0.1, 0.1, 3.05, 10.05] },
  { icao: 0xf00005, reg: "X-TS05", tail: "XTS05", squawk: 0, speed: 274, track: 20, vvel: 320,
    alt: [6350, 7050], at: null, posFrom: STEPS, ext: "00000000", cat: 0,
    age: [21.33, 25.33, 28.32, 4.23, 7.23, 11.23, 15.23, 19.23] },
  { icao: 0xf00006, reg: "", tail: "", squawk: 0, speed: 213, track: 263, vvel: -1344,
    alt: [4525, 4175], at: null, posFrom: STEPS, ext: "00000000", cat: 0,
    age: [1.56, 4.7, 8.69, 11.7, 15.7, 18.7, 4.86, 7.86] },
];

/**
 * Build one /traffic message.
 * @param {object} a Aircraft definition.
 * @param {number} k Message index, 0..STEPS-1.
 * @returns {object} Stratux-shaped traffic object.
 */
function trafficMsg(a, k) {
  const hasPos = k >= a.posFrom;
  const alt = Math.round(a.alt[0] + (a.alt[1] - a.alt[0]) * (k / (STEPS - 1)));
  const ext = a.ext[k] === "1";
  let pos = { lat: 0, lng: 0 };
  let fix = { lat: 0, lng: 0 };
  if (hasPos) {
    const end = dest(HOME, a.at[1], a.at[0] * NM);
    pos = dest(end, (a.track + 180) % 360, a.speed * KT * STEP_S * (STEPS - 1 - k));
    fix = ext ? dest(pos, a.track, a.speed * KT * 0.5) : pos;
  }
  const t = BASE_MS + (k * STEP_S * 1000) + (a.icao & 0xf) * 137;
  const sec = 700 + k * STEP_S + (a.icao & 0xf) * 0.14;
  return {
    Icao_addr: a.icao, Reg: a.reg, Tail: a.tail, Emitter_category: a.cat, SurfaceVehicleType: 0,
    OnGround: false, Addr_type: 0, TargetType: 1, SignalLevel: round(-33 + (k % 3) * 0.4 - (a.icao & 7) * 0.1, 4),
    Squawk: a.squawk, Position_valid: hasPos, Lat: hasPos ? round(pos.lat, 6) : 0, Lng: hasPos ? round(pos.lng, 6) : 0,
    Alt: alt, GnssDiffFromBaroAlt: -250, AltIsGNSS: false, NIC: 8, NACp: 9, Track: a.track, TurnRate: 0,
    Speed: a.speed, Speed_valid: true, Vvel: a.vvel, Timestamp: new Date(t).toISOString(), PriorityStatus: 0,
    Age: a.age[k], AgeLastAlt: a.age[k], Last_seen: rel(sec), Last_alt: rel(sec), Last_GnssDiff: rel(sec),
    Last_GnssDiffAlt: alt + 125, Last_speed: rel(sec), Last_source: 1, ExtrapolatedPosition: ext,
    Last_extrapolation: ext ? rel(sec) : "0001-01-01T00:00:00Z", AgeExtrapolation: ext ? 0.5 : 766.01,
    Lat_fix: hasPos ? round(fix.lat, 6) : 0, Lng_fix: hasPos ? round(fix.lng, 6) : 0, Alt_fix: hasPos ? alt : 0,
    ReceivedMsgs: 40 + k * 7 + (a.icao & 0xf), IsStratux: false,
  };
}

/**
 * Build one /situation message for a sample index.
 * @param {number} i Sample index (100 ms apart).
 * @returns {object} Stratux-shaped situation object.
 */
function situationMsg(i) {
  const jitter = (((i * 7 + 2) % 5) - 2) * 0.00001;
  return {
    GPSLastFixSinceMidnightUTC: round(43200 + i * 0.1, 1), GPSLatitude: round(HOME.lat + jitter, 6),
    GPSLongitude: round(HOME.lng - jitter, 6), GPSFixQuality: 1, GPSHeightAboveEllipsoid: 250,
    GPSGeoidSep: 0, GPSSatellites: 8, GPSSatellitesTracked: 18, GPSSatellitesSeen: 12,
    GPSHorizontalAccuracy: 6.4, GPSNACp: 10, GPSAltitudeMSL: 250, GPSVerticalAccuracy: 6.8,
    GPSVerticalSpeed: 0, GPSLastFixLocalTime: rel(700 + i * 0.1), GPSTrueCourse: 0, GPSTurnRate: 0,
    GPSGroundSpeed: 0, GPSLastGroundTrackTime: rel(700 + i * 0.1),
    GPSTime: new Date(BASE_MS + i * 100).toISOString(), GPSLastGPSTimeStratuxTime: rel(700 + i * 0.1),
    GPSLastValidNMEAMessageTime: rel(700 + i * 0.1), GPSLastValidNMEAMessage: "",
    GPSLastAccuracyTime: rel(700 + i * 0.1), GPSPositionSampleRate: 10, BaroTemperature: 0,
    BaroPressureAltitude: 0, BaroVerticalSpeed: 0, BaroLastMeasurementTime: "0001-01-01T00:00:00Z",
    BaroSourceType: 0, AHRSPitch: 0, AHRSRoll: 0, AHRSGyroHeading: 0, AHRSMagHeading: 0, AHRSSlipSkid: 0,
    AHRSTurnRate: 0, AHRSGLoad: 0, AHRSGLoadMin: 0, AHRSGLoadMax: 0, AHRSLastAttitudeTime: rel(700 + i * 0.1),
    AHRSStatus: 1,
  };
}

/**
 * Write all fixture files.
 * @param {string} outDir Output directory (created if missing).
 */
function main(outDir) {
  fs.mkdirSync(outDir, { recursive: true });
  const traffic = [];
  for (let k = 0; k < STEPS; k++) for (const a of AIRCRAFT) traffic.push(trafficMsg(a, k));
  const situation = Array.from({ length: 20 }, (_, i) => situationMsg(i));
  const jsonl = (rows) => rows.map((o) => JSON.stringify(o)).join("\n") + "\n";
  fs.writeFileSync(path.join(outDir, "traffic.jsonl"), jsonl(traffic));
  fs.writeFileSync(path.join(outDir, "situation.jsonl"), jsonl(situation));
  fs.writeFileSync(path.join(outDir, "situation.json"), JSON.stringify(situation[0], null, 2) + "\n");
}

if (require.main === module) {
  main(process.argv[2] || path.join(__dirname, "..", "test", "fixtures"));
}

module.exports = { AIRCRAFT, HOME, dest };
