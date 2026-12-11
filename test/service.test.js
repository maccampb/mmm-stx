/**
 * MMM-stx V0.2.1 - StratuxService tests with a fake clock and fake sockets.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { StratuxService } = require("../lib/service");
const { validateConfig } = require("../lib/config");
const { lines, json, FakeClock, FakeWebSocket } = require("./helpers");

/**
 * Create a service on fakes.
 * @param {object} [cfg] Config overrides.
 * @param {Function} [fetchJson] Version-check fetcher.
 * @param {string[]} [logs] Collects log lines.
 * @returns {{svc: StratuxService, clock: FakeClock, out: object[]}} Fixture.
 */
function setup(cfg = {}, fetchJson, logs = []) {
  FakeWebSocket.instances = [];
  const clock = new FakeClock();
  const out = [];
  const { config } = validateConfig({ host: "stx.test", port: 8080, staleSeconds: 120, maxAircraft: 10, ...cfg });
  const svc = new StratuxService({
    config, WebSocket: FakeWebSocket, now: clock.now, timers: clock.timers,
    onUpdate: (p) => out.push(p), fetchJson, log: (m) => logs.push(m),
  });
  return { svc, clock, out };
}

/**
 * Open both sockets and feed fixtures.
 * @param {FakeClock} clock Clock.
 */
function goOnline(clock) {
  FakeWebSocket.latest("traffic").open();
  FakeWebSocket.latest("situation").open();
  FakeWebSocket.latest("situation").receive(JSON.stringify(json("situation.json")));
  for (const l of lines("traffic.jsonl")) FakeWebSocket.latest("traffic").receive(l);
  clock.advance(1000);
}

test("connects to both endpoints with the configured host and port", () => {
  const { svc } = setup();
  svc.start();
  assert.deepEqual(FakeWebSocket.instances.map((w) => w.url).sort(),
    ["ws://stx.test:8080/situation", "ws://stx.test:8080/traffic"]);
  assert.ok(FakeWebSocket.instances.every((w) => w.options.handshakeTimeout === 5000), "dead hosts time out");
  svc.stop();
});

test("connecting then online: rows emitted with GPS reference", () => {
  const { svc, clock, out } = setup();
  svc.start();
  clock.advance(1000);
  assert.equal(out.at(-1).status, "connecting");
  goOnline(clock);
  const p = out.at(-1);
  assert.equal(p.status, "online");
  assert.equal(p.refSource, "gps");
  assert.equal(p.server, "stx.test:8080");
  assert.equal(p.refLabel, "from GPS");
  assert.equal(p.rows.length, 6);
  assert.equal(p.rows[0].cells.callsign, "TST442");
  svc.stop();
});

test("server label omits port 80", () => {
  const { svc } = setup({ port: 80 });
  assert.equal(svc.serverLabel(), "stx.test");
});

test("unchanged payloads are not re-emitted", () => {
  const { svc, clock, out } = setup();
  svc.start();
  goOnline(clock);
  const n = out.length;
  clock.advance(5000);
  assert.equal(out.length, n);
  svc.stop();
});

test("reconnect backs off, caps at 30 s, and keeps a single timer per stream", () => {
  const { svc, clock } = setup();
  svc.start();
  for (const d of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
    const sock = FakeWebSocket.latest("traffic");
    sock.fail();
    sock.emit("close");
    const n = FakeWebSocket.instances.length;
    clock.advance(d - 1);
    assert.equal(FakeWebSocket.instances.length, n, `no reconnect before ${d} ms`);
    clock.advance(1);
    assert.equal(FakeWebSocket.instances.length, n + 1, `one reconnect at ${d} ms`);
  }
  svc.stop();
});

test("successful open resets the backoff", () => {
  const { svc, clock } = setup();
  svc.start();
  FakeWebSocket.latest("traffic").fail();
  clock.advance(1000);
  FakeWebSocket.latest("traffic").fail();
  clock.advance(2000);
  FakeWebSocket.latest("traffic").open();
  FakeWebSocket.latest("traffic").fail();
  const n = FakeWebSocket.instances.length;
  clock.advance(1000);
  assert.equal(FakeWebSocket.instances.length, n + 1);
  svc.stop();
});

test("offline: traffic cleared, rows hidden, status offline", () => {
  const { svc, clock, out } = setup();
  svc.start();
  goOnline(clock);
  FakeWebSocket.latest("traffic").fail();
  clock.advance(1000);
  assert.equal(out.at(-1).status, "offline");
  assert.equal(out.at(-1).rows.length, 0);
  clock.advance(1000);
  FakeWebSocket.latest("traffic").open();
  clock.advance(1000);
  assert.equal(out.at(-1).status, "online");
  assert.equal(out.at(-1).rows.length, 0, "table was cleared, nothing stale resurrected");
  svc.stop();
});

test("watchdog: silent /situation resets both sockets; silent /traffic does not", () => {
  const { svc, clock } = setup({ livenessSeconds: 10 });
  svc.start();
  goOnline(clock);
  const sit = FakeWebSocket.latest("situation");
  const tr = FakeWebSocket.latest("traffic");
  for (let i = 0; i < 4; i++) {
    clock.advance(5000);
    sit.receive(JSON.stringify(json("situation.json")));
  }
  assert.equal(tr.terminated, false, "traffic silence alone is normal");
  const n = FakeWebSocket.instances.length;
  clock.advance(13000);
  assert.equal(sit.terminated, true);
  assert.equal(tr.terminated, true);
  assert.equal(FakeWebSocket.instances.length, n + 2, "both reconnect");
  svc.stop();
});

test("GPS loss falls back to home after hysteresis; GPS return switches back", () => {
  const { svc, clock, out } = setup({ homeLat: 46.2, homeLng: -82.9, hysteresisSeconds: 5 });
  svc.start();
  goOnline(clock);
  assert.equal(out.at(-1).refSource, "gps");
  const sit = FakeWebSocket.latest("situation");
  const noFix = JSON.stringify({ ...json("situation.json"), GPSFixQuality: 0 });
  for (let i = 0; i < 8; i++) { clock.advance(1000); sit.receive(noFix); }
  assert.equal(out.at(-1).refSource, "home");
  assert.equal(out.at(-1).refLabel, "from home");
  for (let i = 0; i < 8; i++) { clock.advance(1000); sit.receive(JSON.stringify(json("situation.json"))); }
  assert.equal(out.at(-1).refSource, "gps");
  svc.stop();
});

test("stale targets expire from the display", () => {
  const { svc, clock, out } = setup({ staleSeconds: 30 });
  svc.start();
  goOnline(clock);
  const sit = FakeWebSocket.latest("situation");
  for (let i = 0; i < 40; i++) { clock.advance(1000); sit.receive(JSON.stringify(json("situation.json"))); }
  assert.equal(out.at(-1).rows.length, 0);
  svc.stop();
});

test("malformed messages are ignored", () => {
  const { svc, clock, out } = setup();
  svc.start();
  goOnline(clock);
  FakeWebSocket.latest("traffic").receive("not json");
  FakeWebSocket.latest("situation").receive("{{{");
  clock.advance(1000);
  assert.equal(out.at(-1).rows.length, 6);
  svc.stop();
});

test("stop cancels timers and sockets; no reconnect afterwards", () => {
  const { svc, clock } = setup();
  svc.start();
  goOnline(clock);
  const tr = FakeWebSocket.latest("traffic");
  svc.stop();
  assert.equal(tr.terminated, true);
  assert.equal(clock.pending, 0);
  const n = FakeWebSocket.instances.length;
  clock.advance(120000);
  assert.equal(FakeWebSocket.instances.length, n);
  svc.stop();
});

test("resend re-emits the current payload even if unchanged", () => {
  const { svc, clock, out } = setup();
  svc.start();
  goOnline(clock);
  const n = out.length;
  svc.resend();
  assert.equal(out.length, n + 1);
  svc.stop();
});

test("aircraft stays listed through a no-position message and dims, then hides", () => {
  const { svc, clock, out } = setup({ staleSeconds: 60, dimAfterSeconds: 15 });
  svc.start();
  goOnline(clock);
  const sit = FakeWebSocket.latest("situation");
  const tr = FakeWebSocket.latest("traffic");
  const aca = lines("traffic.jsonl").map((l) => JSON.parse(l)).filter((o) => o.Icao_addr === 15728642).pop();
  tr.receive(JSON.stringify({ ...aca, Age: 0, Position_valid: false }));
  const seen = () => out.at(-1).rows.find((r) => r.cells.callsign === "TST160");
  clock.advance(1000);
  assert.ok(seen(), "still listed after a position-less message");
  assert.equal(seen().dim, false);
  for (let i = 0; i < 20; i++) { clock.advance(1000); sit.receive(JSON.stringify(json("situation.json"))); }
  assert.equal(seen().dim, true, "dim after 15 s without a position");
  for (let i = 0; i < 50; i++) { clock.advance(1000); sit.receive(JSON.stringify(json("situation.json"))); }
  assert.equal(seen(), undefined, "hidden after staleSeconds");
  svc.stop();
});

test("format check: unrecognised stream warns after 20 messages, clears on a good one", () => {
  const logs = [];
  const { svc, clock, out } = setup({}, undefined, logs);
  svc.start();
  goOnline(clock);
  assert.equal(out.at(-1).warning, null);
  const tr = FakeWebSocket.latest("traffic");
  const odd = JSON.stringify({ Icao_addr: 1, Latitude: 1, Longitude: 2 });
  FakeWebSocket.latest("traffic").emit("close");
  clock.advance(1000);
  FakeWebSocket.latest("traffic").open();
  FakeWebSocket.latest("situation").receive(JSON.stringify(json("situation.json")));
  const t2 = FakeWebSocket.latest("traffic");
  assert.notEqual(t2, tr);
  for (let i = 0; i < 19; i++) t2.receive(odd);
  clock.advance(1000);
  assert.equal(out.at(-1).warning, null, "19 is not enough");
  t2.receive(odd);
  clock.advance(1000);
  assert.match(out.at(-1).warning, /Unrecognised Stratux data \(traffic\)/);
  assert.equal(logs.filter((l) => /unrecognised Stratux data format/.test(l)).length, 1, "logged once");
  clock.advance(1000);
  assert.equal(logs.filter((l) => /unrecognised Stratux data format/.test(l)).length, 1);
  t2.receive(lines("traffic.jsonl")[0]);
  clock.advance(1000);
  assert.equal(out.at(-1).warning, null);
  svc.stop();
});

test("format check: unrecognised /situation also warns", () => {
  const { svc, clock, out } = setup();
  svc.start();
  FakeWebSocket.latest("traffic").open();
  FakeWebSocket.latest("situation").open();
  for (let i = 0; i < 20; i++) FakeWebSocket.latest("situation").receive(JSON.stringify({ lat: 1, lon: 2 }));
  clock.advance(1000);
  assert.match(out.at(-1).warning, /\(situation\)/);
  svc.stop();
});

test("version check: tested version, other version, missing field, failure", async () => {
  const cases = [
    [{ Version: "0.5.0" }, /^Stratux version 0\.5\.0$/],
    [{ Version: "9.9" }, /WARNING Stratux version 9\.9; tested with 0\.5\.0/],
    [{}, /no Version field/],
    [() => { throw new Error("nope"); }, /version check failed: nope/],
  ];
  for (const [result, expected] of cases) {
    const logs = [];
    const urls = [];
    const fetchJson = async (u) => { urls.push(u); return typeof result === "function" ? result() : result; };
    const { svc } = setup({}, fetchJson, logs);
    svc.start();
    FakeWebSocket.latest("situation").open();
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(urls, ["http://stx.test:8080/getStatus"]);
    assert.ok(logs.some((l) => expected.test(l)), `${expected} in ${JSON.stringify(logs)}`);
    svc.stop();
  }
});

test("service: WebSocket frames are capped and a hostile Version is sanitized in the log", async () => {
  const logs = [];
  const fetchJson = async () => ({ Version: "\u001b[31mEVIL\nFAKE LOG LINE " + "x".repeat(500) });
  const { svc } = setup({}, fetchJson, logs);
  svc.start();
  assert.equal(FakeWebSocket.latest("traffic").options.maxPayload, 64 * 1024);
  assert.equal(FakeWebSocket.latest("situation").options.maxPayload, 64 * 1024);
  FakeWebSocket.latest("situation").open();
  await new Promise((r) => setImmediate(r));
  const line = logs.find((l) => l.includes("Stratux version"));
  assert.ok(line, JSON.stringify(logs));
  assert.ok(!/[\u0000-\u001f]/.test(line), "no control characters");
  assert.ok(line.length < 120, "bounded");
  svc.stop();
});

test("service: stop() during connecting closes both sockets and nothing reconnects", () => {
  const { svc, clock } = setup();
  svc.start();
  const created = FakeWebSocket.instances.length;
  assert.equal(created, 2, "both sockets are connecting");
  svc.stop();
  assert.ok(FakeWebSocket.instances.every((w) => w.terminated || w.closed), "sockets torn down");
  // A late open or error from the dying sockets, then plenty of time passing.
  for (const w of FakeWebSocket.instances) { w.emit("error", new Error("late")); w.emit("close"); }
  clock.advance(120_000);
  assert.equal(FakeWebSocket.instances.length, created, "no reconnect after stop");
});

/**
 * Keep /situation alive while time passes, so only /traffic is silent.
 * @param {FakeClock} clock Clock.
 * @param {number} ms Milliseconds to advance, in 5 s steps.
 */
function situationOnly(clock, ms) {
  for (let t = 0; t < ms; t += 5000) {
    clock.advance(5000);
    FakeWebSocket.latest("situation").receive(JSON.stringify(json("situation.json")));
  }
}

/** @returns {Promise<void>} Resolves after pending promise callbacks run. */
const flush = () => new Promise((r) => setImmediate(r));

test("traffic stall: silent /traffic while Stratux tracks targets is reconnected", async () => {
  const logs = [];
  const urls = [];
  const fetchJson = async (u) => { urls.push(u); return { Version: "0.5.0", ES_traffic_targets_tracking: 9, UAT_traffic_targets_tracking: 0 }; };
  const { svc, clock } = setup({}, fetchJson, logs);
  svc.start();
  goOnline(clock);
  await flush();
  urls.length = 0;
  const tr = FakeWebSocket.latest("traffic");
  const sit = FakeWebSocket.latest("situation");
  situationOnly(clock, 55000);
  await flush();
  assert.equal(urls.length, 0, "no check before 60 s of silence");
  situationOnly(clock, 10000);
  await flush();
  assert.deepEqual(urls, ["http://stx.test:8080/getStatus"]);
  assert.equal(tr.terminated, true, "stalled /traffic dropped");
  assert.equal(sit.terminated, false, "/situation left alone");
  assert.ok(logs.some((l) => /^traffic: no data for \d+ s while Stratux tracks 9 targets, reconnecting$/.test(l)), JSON.stringify(logs));
  assert.ok(logs.includes("traffic: closed"), "close is logged");
  clock.advance(1000);
  assert.notEqual(FakeWebSocket.latest("traffic"), tr, "/traffic reconnects");
  svc.stop();
});

test("traffic stall: no reconnect when Stratux tracks nothing; checks are rate-limited", async () => {
  const logs = [];
  let calls = 0;
  const fetchJson = async () => { calls++; return { ES_traffic_targets_tracking: 0, UAT_traffic_targets_tracking: 0 }; };
  const { svc, clock } = setup({}, fetchJson, logs);
  svc.start();
  goOnline(clock);
  await flush();
  calls = 0;
  const tr = FakeWebSocket.latest("traffic");
  for (let i = 0; i < 26; i++) { situationOnly(clock, 5000); await flush(); }
  assert.equal(tr.terminated, false, "an empty sky is normal");
  assert.equal(calls, 2, "one check per 60 s of silence");
  svc.stop();
});

test("traffic stall: messages on /traffic prevent the check; a failed check only logs", async () => {
  const logs = [];
  let fail = false;
  let calls = 0;
  const fetchJson = async () => { calls++; if (fail) throw new Error("nope"); return { ES_traffic_targets_tracking: 3 }; };
  const { svc, clock } = setup({}, fetchJson, logs);
  svc.start();
  goOnline(clock);
  await flush();
  calls = 0;
  const tr = FakeWebSocket.latest("traffic");
  const msg = lines("traffic.jsonl")[0];
  for (let i = 0; i < 30; i++) { situationOnly(clock, 5000); tr.receive(msg); await flush(); }
  assert.equal(calls, 0, "flowing /traffic is never checked");
  fail = true;
  situationOnly(clock, 65000);
  await flush();
  assert.equal(calls, 1);
  assert.equal(tr.terminated, false);
  assert.ok(logs.includes("traffic check failed: nope"), JSON.stringify(logs));
  svc.stop();
});

test("traffic stall: no check without a fetcher or while /situation is down", async () => {
  const { svc, clock } = setup();
  svc.start();
  goOnline(clock);
  const tr = FakeWebSocket.latest("traffic");
  situationOnly(clock, 120000);
  assert.equal(tr.terminated, false, "without fetchJson the check is skipped");
  svc.stop();

  let calls = 0;
  const s2 = setup({}, async () => { calls++; return { ES_traffic_targets_tracking: 5 }; });
  s2.svc.start();
  FakeWebSocket.latest("traffic").open();
  s2.clock.advance(120000);
  await flush();
  assert.equal(calls, 0, "situation never opened: no check");
  s2.svc.stop();
});

test("socket close is logged with its code", () => {
  const logs = [];
  const { svc, clock } = setup({}, undefined, logs);
  svc.start();
  goOnline(clock);
  FakeWebSocket.latest("situation").emit("close", 1006);
  assert.ok(logs.includes("situation: closed (code 1006)"), JSON.stringify(logs));
  clock.advance(1000);
  FakeWebSocket.latest("situation").fail();
  assert.equal(logs.filter((l) => l.includes("closed")).length, 1, "a failed connect attempt logs only its error");
  svc.stop();
  assert.equal(logs.filter((l) => l.includes("closed")).length, 1, "stop() does not log closes");
});

test("traffic stall: repeated reconnects with no traffic back off, and traffic resets the backoff", async () => {
  const logs = [];
  const fetchJson = async () => ({ ES_traffic_targets_tracking: 2 });
  const { svc, clock } = setup({}, fetchJson, logs);
  svc.start();
  goOnline(clock);
  await flush();
  const reconnectTimes = [];
  const start = clock.t;
  const first = FakeWebSocket.latest("traffic");
  for (let i = 0; i < 160; i++) {
    situationOnly(clock, 5000);
    await flush();
    const tr = FakeWebSocket.latest("traffic");
    if (tr !== first && !tr.opened) {
      tr.opened = true;
      reconnectTimes.push(clock.t - start);
      tr.open();
    }
  }
  // 800 s of silence: stall reconnects near 60, 180, 420 s (wait 60, 120, 240 s), then not again before 900 s.
  assert.equal(reconnectTimes.length, 3, JSON.stringify(reconnectTimes));
  const gaps = reconnectTimes.map((t, i) => t - (i ? reconnectTimes[i - 1] : 0));
  assert.ok(gaps[1] > 1.8 * gaps[0] && gaps[2] > 1.8 * gaps[1], `gaps grow: ${gaps}`);
  FakeWebSocket.latest("traffic").receive(lines("traffic.jsonl")[0]);
  assert.equal(svc.stallStrikes, 0, "a /traffic message resets the backoff");
  svc.stop();
});

test("traffic stall: a check that never settles is abandoned after 60 s", async () => {
  const logs = [];
  let calls = -1;
  const fetchJson = () => {
    calls++;
    if (calls < 1) return Promise.resolve({ Version: "0.5.0" });
    return calls === 1 ? new Promise(() => {}) : Promise.resolve({ ES_traffic_targets_tracking: 4 });
  };
  const { svc, clock } = setup({}, fetchJson, logs);
  svc.start();
  FakeWebSocket.latest("traffic").open();
  FakeWebSocket.latest("situation").open();
  clock.advance(1000);
  await flush();
  assert.equal(calls, 0, "only the version check so far");
  const tr = FakeWebSocket.latest("traffic");
  situationOnly(clock, 65000);
  await flush();
  assert.equal(calls, 1, "first check hangs");
  situationOnly(clock, 65000);
  await flush();
  assert.equal(calls, 2, "hung check abandoned, a new one runs");
  assert.equal(tr.terminated, true, "and the stall is still recovered");
  svc.stop();
});
