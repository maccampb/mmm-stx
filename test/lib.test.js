/**
 * MMM-stx V0.2.0 - unit tests for units, geo, config, parse, table,
 * reference and rows.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const u = require("../lib/units");
const geo = require("../lib/geo");
const { validateConfig } = require("../lib/config");
const { parseTraffic, parseSituation, cleanText } = require("../lib/parse");
const { TargetTable } = require("../lib/table");
const { ReferencePoint } = require("../lib/reference");
const { buildRows } = require("../lib/rows");
const { lines, json } = require("./helpers");

const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);

test("units: every combination round-trips and matches known values", () => {
  near(u.altFromFt(1000, "m"), 304.8, 1e-9);
  assert.equal(u.altFromFt(1000, "ft"), 1000);
  near(u.altToFt(u.altFromFt(8100, "m"), "m"), 8100, 1e-9);
  near(u.speedFromKt(100, "kmh"), 185.2, 1e-9);
  near(u.speedFromKt(100, "mph"), 115.0779, 1e-3);
  assert.equal(u.speedFromKt(100, "kt"), 100);
  near(u.distFromM(1852, "nm"), 1, 1e-12);
  near(u.distFromM(1609.344, "mi"), 1, 1e-12);
  near(u.distFromM(1000, "km"), 1, 1e-12);
  for (const unit of Object.keys(u.DIST_UNITS)) near(u.distToM(u.distFromM(12345, unit), unit), 12345, 1e-6);
  near(u.vsFromFpm(-1000, "m"), -5.08, 1e-9);
  assert.equal(u.vsFromFpm(-1000, "ft"), -1000);
});

test("geo: known distance and bearings", () => {
  near(geo.distanceM(0, 0, 0, 1), 111194.9, 1);
  near(geo.bearingDeg(0, 0, 1, 0), 0, 1e-9);
  near(geo.bearingDeg(0, 0, 0, 1), 90, 1e-9);
  near(geo.bearingDeg(0, 0, -1, 0), 180, 1e-9);
  near(geo.bearingDeg(0, 0, 0, -1), 270, 1e-9);
  assert.equal(geo.distanceM(43, -79, 43, -79), 0);
});

test("config: host required, defaults, bad values fall back with warnings", () => {
  assert.ok(validateConfig({}).errors.length);
  assert.ok(validateConfig({ host: "http://evil/x" }).errors.length);
  assert.ok(validateConfig({ host: "a b" }).errors.length);
  assert.ok(validateConfig({ host: "stx", port: 70000 }).errors.length);
  const ok = validateConfig({ host: "192.168.0.50" });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.config.port, 80);
  assert.equal(ok.config.altitudeUnit, "ft");
  const bad = validateConfig({ host: "stx", altitudeUnit: "yards", speedUnit: 3, distanceUnit: "x",
    maxAircraft: -4, columns: ["nope"], homeLat: 12 });
  assert.deepEqual(bad.errors, []);
  assert.equal(bad.config.altitudeUnit, "ft");
  assert.equal(bad.config.speedUnit, "kt");
  assert.equal(bad.config.distanceUnit, "nm");
  assert.equal(bad.config.maxAircraft, 5);
  assert.equal(bad.config.homeLat, null);
  assert.ok(bad.warnings.length >= 5);
  const good = validateConfig({ host: "stx", altitudeUnit: "m", homeLat: 1, homeLng: 2, columns: ["icao"] });
  assert.equal(good.config.altitudeUnit, "m");
  assert.equal(good.config.homeLng, 2);
  assert.deepEqual(good.config.columns, ["icao"]);
});

test("parse: fixture messages normalise correctly", () => {
  const all = lines("traffic.jsonl").map(parseTraffic);
  assert.ok(all.every((t) => t && Number.isInteger(t.icao)));
  assert.ok(all.some((t) => t.positionValid && t.alt > 0 && t.speed > 0));
  assert.ok(all.some((t) => !t.positionValid && t.lat === null));
  const t = all.find((x) => x.tail === "TST160");
  assert.equal(t.hex, "F00002");
  assert.equal(t.reg, "X-TS02");
  assert.equal(t.squawk, "3456");
  assert.equal(t.onGround, false);
});

test("parse: recognised flag tells known from unknown data formats", () => {
  assert.ok(lines("traffic.jsonl").every((l) => parseTraffic(l).recognised));
  assert.equal(parseTraffic('{"Icao_addr":1}').recognised, false);
  assert.equal(parseTraffic('{"Icao_addr":1,"Position_valid":"yes","Lat":1,"Lng":1,"Alt":1,"Speed":1,"Track":1,"Age":1}').recognised, false);
  assert.equal(parseSituation(JSON.stringify(json("situation.json"))).recognised, true);
  assert.equal(parseSituation("{}").recognised, false);
});

test("parse: malformed and hostile input", () => {
  for (const bad of ["", "nope", "[]", "null", "{}", '{"Icao_addr":-1}', '{"Icao_addr":1.5}',
    '{"Icao_addr":99999999}']) assert.equal(parseTraffic(bad), null, bad);
  const t = parseTraffic(JSON.stringify({ Icao_addr: 255, Tail: "<img onerror=x>\u0007  ", Position_valid: true,
    Lat: 91, Lng: 0, Squawk: 99999, Age: -5 }));
  assert.equal(t.positionValid, false);
  assert.equal(t.squawk, null);
  assert.equal(t.age, 0);
  assert.equal(t.hex, "0000FF");
  assert.ok(t.tail.length <= 12);
  assert.equal(parseTraffic('{"Icao_addr":1,"Lat":0,"Lng":0,"Position_valid":true}').positionValid, false);
});

test("parse: situation fix validity", () => {
  const s = parseSituation(JSON.stringify(json("situation.json")));
  assert.equal(s.valid, true);
  assert.equal(parseSituation(JSON.stringify({ GPSFixQuality: 0, GPSLatitude: 1, GPSLongitude: 2 })).valid, false);
  assert.equal(parseSituation(JSON.stringify({ GPSFixQuality: 1, GPSLatitude: 0, GPSLongitude: 0 })).valid, false);
  assert.equal(parseSituation(JSON.stringify({ GPSFixQuality: 1 })).valid, false);
  assert.equal(parseSituation("garbage"), null);
});

test("table: update, merge tail, expire by Age and local clock", () => {
  let now = 100000;
  const tbl = new TargetTable(() => now);
  tbl.update(parseTraffic(JSON.stringify({ Icao_addr: 1, Tail: "ABC", Reg: "C-X", Age: 0 })));
  tbl.update(parseTraffic(JSON.stringify({ Icao_addr: 1, Tail: "", Reg: "", Age: 0 })));
  assert.equal(tbl.list()[0].tail, "ABC");
  assert.equal(tbl.list()[0].reg, "C-X");
  tbl.update(parseTraffic(JSON.stringify({ Icao_addr: 2, Age: 50 })));
  assert.equal(tbl.expire(30), 1);
  assert.equal(tbl.list().length, 1);
  now += 31000;
  assert.equal(tbl.expire(30), 1);
  assert.equal(tbl.list().length, 0);
});

test("reference: first observation immediate, later changes need hysteresis", () => {
  let now = 0;
  const r = new ReferencePoint({ homeLat: 10, homeLng: 20, hysteresisSeconds: 5 }, () => now);
  r.observe({ valid: true, lat: 1, lng: 2 });
  assert.equal(r.current().source, "gps");
  r.observe({ valid: false });
  assert.equal(r.current().source, "gps");
  now = 4000; r.observe({ valid: false });
  assert.equal(r.current().source, "gps");
  now = 5000; r.observe({ valid: false });
  assert.deepEqual(r.current(), { source: "home", lat: 10, lng: 20 });
  now = 6000; r.observe({ valid: true, lat: 1, lng: 2 });
  now = 7000; r.observe({ valid: false });
  now = 8000; r.observe({ valid: true, lat: 1, lng: 2 });
  assert.equal(r.current().source, "home", "flapping resets the timer");
  now = 13000; r.observe({ valid: true, lat: 1, lng: 2 });
  assert.equal(r.current().source, "gps");
});

test("reference: no home and no GPS gives none; GPS then applies at once", () => {
  const r = new ReferencePoint({ homeLat: null, homeLng: null, hysteresisSeconds: 5 }, () => 0);
  r.observe({ valid: false });
  assert.equal(r.current().source, "none");
  r.observe({ valid: true, lat: 3, lng: 4 });
  assert.deepEqual(r.current(), { source: "gps", lat: 3, lng: 4 });
});

/**
 * Build targets and a reference from the fixtures.
 * @returns {{targets: object[], ref: object}} Latest target per aircraft and GPS ref.
 */
function fixtureWorld() {
  const map = new Map();
  for (const l of lines("traffic.jsonl")) {
    const t = parseTraffic(l);
    map.set(t.icao, t);
  }
  const s = parseSituation(JSON.stringify(json("situation.json")));
  return { targets: [...map.values()], ref: { source: "gps", lat: s.lat, lng: s.lng } };
}

test("rows: fixture world filters, sorts, converts", () => {
  const { targets, ref } = fixtureWorld();
  const cfg = validateConfig({ host: "x", maxAircraft: 10 }).config;
  const out = buildRows(targets, ref, cfg);
  assert.equal(out.rows.length, 6, "4 with positions plus 2 Mode-S-only");
  const placed = out.rows.filter((r) => !r.noPosition);
  assert.equal(placed.length, 4);
  assert.deepEqual(out.rows.slice(0, 4), placed, "positioned aircraft come first");
  const d = placed.map((r) => Number(r.cells.dist));
  assert.deepEqual(d, [...d].sort((a, b) => a - b));
  const modeS = out.rows.slice(4);
  assert.ok(modeS.every((r) => r.noPosition && r.cells.dist === "no position" && r.cells.bearing === "no position"));
  const cgkto = modeS.find((r) => r.cells.reg === "X-TS05");
  assert.equal(cgkto.cells.callsign, "XTS05");
  assert.equal(cgkto.cells.alt, "7050", "altitude/speed/track still shown without a position");
  assert.equal(cgkto.cells.speed, "274");
  assert.equal(cgkto.cells.track, "020°");
  assert.equal(modeS.find((r) => r.cells.callsign === "F00006") !== undefined, true, "no tail or reg falls back to ICAO hex");
  const aca = out.rows.find((r) => r.cells.callsign === "TST160");
  assert.equal(aca.cells.alt, "8100");
  assert.equal(aca.cells.speed, "249");
  assert.equal(aca.cells.track, "143°");
  assert.equal(aca.cells.vs, "–");
  assert.equal(aca.cells.dist, "8.1");
  assert.equal(aca.cells.bearing, "354°");
  assert.deepEqual(out.columns.map((c) => c.label),
    ["Flight", "Alt ft", "Spd kt", "TRK", "VS ft/min", "Dist nm", "BRG"]);
});

test("rows: metric units, filters and truncation", () => {
  const { targets, ref } = fixtureWorld();
  const metric = validateConfig({ host: "x", maxAircraft: 10, altitudeUnit: "m", speedUnit: "kmh", distanceUnit: "km" }).config;
  const out = buildRows(targets, ref, metric);
  const aca = out.rows.find((r) => r.cells.callsign === "TST160");
  assert.equal(aca.cells.alt, "2469");
  assert.equal(aca.cells.speed, "461");
  assert.equal(aca.cells.dist, "15");
  assert.equal(out.rows.find((r) => r.cells.callsign === "TST442").cells.vs, "▼ 3.6");
  assert.ok(out.columns.some((c) => c.label === "VS m/s"));

  const lowOnly = buildRows(targets, ref, validateConfig({ host: "x", maxAlt: 1000, altitudeUnit: "m" }).config);
  assert.deepEqual(lowOnly.rows.map((r) => r.cells.callsign), ["TST442"], "altitude filter applies to Mode-S-only too");
  const near10 = buildRows(targets, ref, validateConfig({ host: "x", maxRange: 10, distanceUnit: "km" }).config);
  assert.deepEqual(near10.rows.filter((r) => !r.noPosition).map((r) => r.cells.callsign), ["TST442"]);
  assert.equal(near10.rows.filter((r) => r.noPosition).length, 2, "range cannot apply to aircraft without a position");
  const two = buildRows(targets, ref, validateConfig({ host: "x", maxAircraft: 2 }).config);
  assert.equal(two.rows.length, 2);
  assert.equal(two.total, 6);
  const hi = buildRows(targets, ref, validateConfig({ host: "x", minAlt: 20000 }).config);
  assert.equal(hi.rows.length, 0);
});

test("rows: no reference gives no distance and no range filtering; callsign fallback; ground", () => {
  const mk = (o) => parseTraffic(JSON.stringify({ Position_valid: true, Lat: 1, Lng: 1, Alt: 100, ...o }));
  const targets = [mk({ Icao_addr: 10, Tail: "", Reg: "C-REG" }), mk({ Icao_addr: 11, Tail: "", Reg: "" }),
    mk({ Icao_addr: 12, Tail: "GND", OnGround: true })];
  const cfg = validateConfig({ host: "x", maxRange: 1 }).config;
  const out = buildRows(targets, { source: "none", lat: null, lng: null }, cfg);
  assert.deepEqual(out.rows.map((r) => r.cells.callsign), ["C-REG", "00000B"]);
  assert.equal(out.rows[0].cells.dist, "--");
  const shown = buildRows(targets, { source: "none" }, validateConfig({ host: "x", hideOnGround: false }).config);
  assert.equal(shown.rows.length, 3);
});

test("fixtures are synthetic: regenerate byte for byte from tools/make-fixtures.js", () => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const { execFileSync } = require("node:child_process");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stx-fx-"));
  try {
    execFileSync(process.execPath, [path.join(__dirname, "..", "tools", "make-fixtures.js"), dir]);
    for (const f of ["traffic.jsonl", "situation.jsonl", "situation.json"]) {
      assert.equal(fs.readFileSync(path.join(dir, f), "utf8"),
        fs.readFileSync(path.join(__dirname, "fixtures", f), "utf8"), `${f} differs from the generator output`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  const s = json("situation.json");
  assert.equal(s.GPSLatitude, 45);
  assert.equal(s.GPSLongitude, -75);
  assert.equal(s.GPSLastValidNMEAMessage, "");
  assert.ok(lines("traffic.jsonl").every((l) => (JSON.parse(l).Icao_addr >> 16) === 0xf0), "ICAO addresses are in the reserved F0xxxx block");
});

test("config: hideColumns removes columns from the default or custom list", () => {
  const def = validateConfig({ host: "x", hideColumns: ["vs", "bearing"] });
  assert.deepEqual(def.config.columns, ["callsign", "alt", "speed", "track", "dist"]);
  assert.deepEqual(def.warnings, []);
  const custom = validateConfig({ host: "x", columns: ["dist", "callsign", "vs"], hideColumns: ["callsign"] });
  assert.deepEqual(custom.config.columns, ["dist", "vs"]);
  assert.deepEqual(validateConfig({ host: "x", hideColumns: [] }).config.columns, validateConfig({ host: "x" }).config.columns);
  const hidden = validateConfig({ host: "x", hideColumns: ["nope"] });
  assert.equal(hidden.warnings.length, 1);
  assert.equal(hidden.config.columns.length, 7, "bad list is ignored");
  const all = validateConfig({ host: "x", columns: ["alt"], hideColumns: ["alt"] });
  assert.deepEqual(all.config.columns, ["alt"], "hiding everything is refused");
  assert.equal(all.warnings.length, 1);
  assert.equal(validateConfig({ host: "x", hideColumns: "vs" }).warnings.length, 1);
});

test("squawk 0 (never received) is not shown as 0000; real codes are", () => {
  const mk = (sq) => parseTraffic(JSON.stringify({ Icao_addr: 1, Position_valid: true, Lat: 1, Lng: 1, Squawk: sq }));
  assert.equal(mk(0).squawk, null);
  assert.equal(mk(1200).squawk, "1200");
  assert.equal(mk(7700).squawk, "7700");
});

test("config: maxRange <= 0, minAlt > maxAlt, unknown keys and IPv6 hosts are reported", () => {
  const r = validateConfig({ host: "x", maxRange: 0, minAlt: 5000, maxAlt: 1000, maxAircaft: 3 });
  assert.equal(r.config.maxRange, null);
  assert.equal(r.config.minAlt, null);
  assert.equal(r.config.maxAlt, null);
  assert.equal(r.warnings.length, 3);
  assert.ok(r.warnings.some((w) => w.startsWith("maxAircaft")));
  assert.ok(validateConfig({ host: "fe80::1" }).errors[0].includes("IPv6"));
  assert.equal(validateConfig({ host: "x", maxRange: 25 }).config.maxRange, 25);
});

test("sticky: a no-position message updates alt/speed it carries and keeps the old position", () => {
  let now = 1_000_000;
  const tbl = new TargetTable(() => now);
  const msg = (o) => parseTraffic(JSON.stringify({ Icao_addr: 8, Tail: "STK2", Age: 0, ...o }));
  tbl.update(msg({ Position_valid: true, Lat: 10, Lng: 20, Alt: 5000, Speed_valid: true, Speed: 200, Track: 90 }));
  now += 1000;
  tbl.update(msg({ Position_valid: false, Alt: 5400, Speed_valid: true, Speed: 210, Track: 95 }));
  let t = tbl.list()[0];
  assert.equal(t.alt, 5400);
  assert.equal(t.speed, 210);
  assert.equal(t.track, 95);
  assert.equal(t.lat, 10);
  now += 1000;
  tbl.update(msg({ Position_valid: false, Alt: 0, Speed_valid: false }));
  t = tbl.list()[0];
  assert.equal(t.alt, 5400, "never-received zeros do not overwrite known values");
  assert.equal(t.speed, 210);
});

test("sticky: an older out-of-order position does not replace a newer one", () => {
  const now = 1_000_000;
  const tbl = new TargetTable(() => now);
  const msg = (o) => parseTraffic(JSON.stringify({ Icao_addr: 9, Tail: "STK3", Position_valid: true, ...o }));
  tbl.update(msg({ Lat: 10, Lng: 20, Age: 1 }));
  tbl.update(msg({ Lat: 11, Lng: 21, Age: 30 }));
  assert.equal(tbl.list()[0].lat, 10);
});

test("table: an old out-of-order message keeps newer values; extrapolated jitter does not", () => {
  const now = 1_000_000;
  const tbl = new TargetTable(() => now);
  const msg = (o) => parseTraffic(JSON.stringify({ Icao_addr: 21, Tail: "OOO1", Position_valid: true, Speed_valid: true, ...o }));
  tbl.update(msg({ Age: 1, Lat: 10, Lng: 20, Alt: 5000, Speed: 200, Track: 90, Vvel: 100, Squawk: 1200 }));
  tbl.update(msg({ Age: 30, Lat: 11, Lng: 21, Alt: 4000, Speed: 150, Track: 10, Vvel: -500, Squawk: 7000 }));
  const t = tbl.list()[0];
  assert.deepEqual([t.lat, t.alt, t.speed, t.track, t.vvel, t.squawk], [10, 5000, 200, 90, 100, "1200"]);
  // Extrapolated target: Age is the age of the last real fix, so now-Age jitters by ms.
  const tb2 = new TargetTable(() => now);
  const ex = (age, lat) => parseTraffic(JSON.stringify({ Icao_addr: 22, Tail: "EXT1", Position_valid: true, ExtrapolatedPosition: true, Lat: lat, Lng: 20, Age: age }));
  tb2.update(ex(22.3, 10));
  tb2.update(ex(22.31, 10.01));
  assert.equal(tb2.list()[0].lat, 10.01, "newer extrapolated position is kept");
});

test("parse: track and vvel of exactly 0 without a valid speed are 'never received'", () => {
  const mk = (o) => parseTraffic(JSON.stringify({ Icao_addr: 1, Position_valid: true, Lat: 1, Lng: 1, ...o }));
  const none = mk({ Speed_valid: false, Track: 0, Vvel: 0 });
  assert.equal(none.track, null);
  assert.equal(none.vvel, null);
  assert.equal(mk({ Speed_valid: false, Track: 45, Vvel: 0 }).track, 45, "a non-zero track is kept");
  const real = mk({ Speed_valid: true, Speed: 100, Track: 0, Vvel: 0 });
  assert.equal(real.track, 0, "valid speed: a real 000 stays");
  assert.equal(real.vvel, 0);
});

test("cleanText trims after truncating and honours max", () => {
  assert.equal(cleanText("ABCDEFGHIJK LMN"), "ABCDEFGHIJK");
  assert.equal(cleanText("  AB  "), "AB");
  assert.equal(cleanText("0.5.0" + " ".repeat(30) + "x", 20), "0.5.0");
  assert.equal(cleanText("a\u001b[31mb\n"), "a[31mb");
  assert.equal(cleanText(5), "");
});

test("config: hideColumns reaches buildRows; URL host and refused hideColumns are reported", () => {
  const cfg = validateConfig({ host: "x", hideColumns: ["vs", "bearing"] }).config;
  const t = parseTraffic(JSON.stringify({ Icao_addr: 1, Tail: "HC1", Position_valid: true, Lat: 1, Lng: 1, Alt: 100 }));
  const out = buildRows([t], { source: "gps", lat: 1, lng: 1.1 }, cfg);
  assert.deepEqual(out.columns.map((c) => c.id), ["callsign", "alt", "speed", "track", "dist"]);
  assert.match(validateConfig({ host: "http://10.0.0.5" }).errors[0], /not a URL/);
  const refused = validateConfig({ host: "x", columns: ["alt"], hideColumns: ["alt"] });
  assert.deepEqual(refused.config.hideColumns, []);
});

test("review fixes: null home is unset, bad hideOnGround warns, angle and distance formatting", () => {
  const nul = validateConfig({ host: "x", homeLat: null, homeLng: null });
  assert.deepEqual(nul.warnings, []);
  const hg = validateConfig({ host: "x", hideOnGround: "true" });
  assert.equal(hg.config.hideOnGround, true);
  assert.equal(hg.warnings.length, 1);
  const mk = (o) => parseTraffic(JSON.stringify({ Icao_addr: 1, Position_valid: true, Lat: 1, Lng: 1, ...o }));
  const cfg = validateConfig({ host: "x" }).config;
  const row = (o, ref) => buildRows([mk(o)], ref, cfg).rows[0].cells;
  assert.equal(row({ Track: -5 }, { source: "none" }).track, "355°");
  assert.equal(row({ Track: 359.6 }, { source: "none" }).track, "000°");
  const at = (m) => ({ source: "gps", lat: 1 - m / 111194.9, lng: 1 });
  assert.equal(row({}, at(18450)).dist, "10");
  assert.equal(row({}, at(18000)).dist, "9.7");
});

test("sticky: invalid-position message keeps the last position; hides only after staleSeconds", () => {
  let now = 1_000_000;
  const tbl = new TargetTable(() => now);
  const msg = (o) => parseTraffic(JSON.stringify({ Icao_addr: 7, Tail: "STK1", Age: 0, ...o }));
  tbl.update(msg({ Position_valid: true, Lat: 10, Lng: 20, Alt: 5000, Speed_valid: true, Speed: 200 }));
  now += 5000;
  tbl.update(msg({ Position_valid: false, Lat: 0, Lng: 0, Alt: 0 }));
  const t = tbl.list()[0];
  assert.equal(t.positionValid, true);
  assert.deepEqual([t.lat, t.lng, t.alt, t.speed], [10, 20, 5000, 200]);
  assert.equal(Math.round(t.posAgeS), 5, "age counts from the last real position");
  now += 100000;
  assert.equal(tbl.expire(120), 0, "still shown 105 s after last position");
  now += 20000;
  assert.equal(tbl.expire(120), 1, "gone after 125 s");
});

test("sticky: seenAt never moves backwards; position refresh resets the age", () => {
  let now = 500000;
  const tbl = new TargetTable(() => now);
  const msg = (o) => parseTraffic(JSON.stringify({ Icao_addr: 8, Position_valid: true, Lat: 1, Lng: 1, ...o }));
  tbl.update(msg({ Age: 0 }));
  now += 10000;
  tbl.update(msg({ Age: 40 }));
  assert.equal(Math.round(tbl.list()[0].posAgeS), 10, "an old-looking message does not rewind");
  tbl.update(msg({ Age: 0 }));
  assert.equal(Math.round(tbl.list()[0].posAgeS), 0);
});

test("sticky: a never-positioned target expires by last message", () => {
  let now = 0;
  const tbl = new TargetTable(() => now);
  tbl.update(parseTraffic(JSON.stringify({ Icao_addr: 9, Age: 0 })));
  now = 119000;
  assert.equal(tbl.expire(120), 0);
  now = 121000;
  assert.equal(tbl.expire(120), 1);
});

test("rows: range and altitude hysteresis keep a shown aircraft in at the edge", () => {
  const mk = (alt) => ({ ...parseTraffic(JSON.stringify({ Icao_addr: 5, Tail: "EDGE", Position_valid: true,
    Lat: 1, Lng: 1, Alt: alt })), posAgeS: 0 });
  const ref = { source: "gps", lat: 1 - 10.3 * 1852 / 111194.9, lng: 1 };
  const cfg = validateConfig({ host: "x", maxRange: 10, maxAlt: 5000 }).config;
  const t = mk(5050);
  const first = buildRows([t], ref, cfg);
  assert.equal(first.rows.length, 0, "10.3 nm and 5050 ft are outside when not yet shown");
  const held = buildRows([mk(4000)], { source: "gps", lat: 1 - 9 * 1852 / 111194.9, lng: 1 }, cfg).passed;
  assert.ok(held.has("000005"));
  const stay = buildRows([t], ref, cfg, held);
  assert.equal(stay.rows.length, 1, "shown aircraft stays within +5% range and +100 ft");
  const far = buildRows([mk(5300)], ref, cfg, held);
  assert.equal(far.rows.length, 0, "but leaves when clearly outside");
});

test("rows: dim flag follows dimAfterSeconds; dim never exceeds stale", () => {
  const t = (age) => ({ ...parseTraffic(JSON.stringify({ Icao_addr: 6, Position_valid: true, Lat: 1, Lng: 1 })), posAgeS: age });
  const cfg = validateConfig({ host: "x", dimAfterSeconds: 15 }).config;
  assert.equal(buildRows([t(10)], { source: "none" }, cfg).rows[0].dim, false);
  assert.equal(buildRows([t(20)], { source: "none" }, cfg).rows[0].dim, true);
  const clamp = validateConfig({ host: "x", staleSeconds: 10, dimAfterSeconds: 50 }).config;
  assert.equal(clamp.dimAfterSeconds, 10);
  assert.equal(validateConfig({ host: "x" }).config.staleSeconds, 120);
});

test("sticky: callsign is not replaced by the bare registration (no label flip-flop)", () => {
  const tbl = new TargetTable(() => 0);
  const msg = (tail, reg) => parseTraffic(JSON.stringify({ Icao_addr: 3, Tail: tail, Reg: reg, Age: 0 }));
  tbl.update(msg("X-TS02", "X-TS02"));
  assert.equal(tbl.list()[0].tail, "X-TS02", "registration until a callsign is heard");
  tbl.update(msg("TST160", "X-TS02"));
  assert.equal(tbl.list()[0].tail, "TST160");
  tbl.update(msg("X-TS02", "X-TS02"));
  assert.equal(tbl.list()[0].tail, "TST160", "callsign kept");
  tbl.update(msg("XTS02", "X-TS02"));
  assert.equal(tbl.list()[0].tail, "TST160", "hyphenless registration also ignored");
  tbl.update(msg("TST161", "X-TS02"));
  assert.equal(tbl.list()[0].tail, "TST161", "a genuinely new callsign replaces it");
});

test("parse/rows: Stratux 'never received' zeros are shown as unknown (real X-TS09 message shape)", () => {
  const raw = JSON.stringify({ Icao_addr: 12600000, Tail: "X-TS09", Reg: "X-TS09", Alt: 0, Speed: 0,
    Speed_valid: false, Track: 0, Vvel: 0, Position_valid: false, Lat: 0, Lng: 0, Age: 5 });
  const t = parseTraffic(raw);
  assert.deepEqual([t.alt, t.speed, t.track, t.vvel], [null, null, null, null]);
  const cells = buildRows([{ ...t, posAgeS: 0 }], { source: "none" }, validateConfig({ host: "x" }).config).rows[0].cells;
  assert.deepEqual([cells.alt, cells.speed, cells.track, cells.vs], ["--", "--", "--", "--"]);
  const real = parseTraffic(JSON.stringify({ Icao_addr: 5, Alt: 2625, Speed: 201, Speed_valid: true, Track: 236,
    Vvel: 2496, Position_valid: false, Lat: 0, Lng: 0 }));
  assert.deepEqual([real.alt, real.speed, real.track, real.vvel], [2625, 201, 236, 2496], "real Mode-S data kept");
  const grounded = parseTraffic(JSON.stringify({ Icao_addr: 6, Alt: 0, Speed: 0, Speed_valid: false, Track: 0,
    Position_valid: true, Lat: 1, Lng: 1 }));
  assert.equal(grounded.alt, 0, "a positioned aircraft at 0 ft keeps its altitude");
});
