/**
 * MMM-stx V0.2.1 - node_helper wiring tests (MagicMirror's NodeHelper is
 * stubbed because it only exists inside a MagicMirror install).
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Module = require("node:module");
const { startMock } = require("./mock-stratux");

const origLoad = Module._load;
Module._load = function load(request, ...rest) {
  if (request === "node_helper") return { create: (def) => def };
  return origLoad.call(this, request, ...rest);
};
const helper = require("../node_helper");
Module._load = origLoad;

/**
 * Build a helper instance that records notifications.
 * @returns {object} Helper with `sent` array.
 */
function make() {
  const h = Object.create(helper);
  h.sent = [];
  h.sendSocketNotification = (n, p) => h.sent.push([n, p]);
  h.start();
  return h;
}

test("invalid config reports a config-error and opens no connection", () => {
  const h = make();
  const errors = [];
  const orig = console.error;
  console.error = (m) => errors.push(m);
  try {
    h.socketNotificationReceived("STX_CONFIG", { port: 80 });
  } finally {
    console.error = orig;
  }
  assert.equal(h.service, null);
  assert.equal(h.sent[0][0], "STX_DATA");
  assert.equal(h.sent[0][1].status, "config-error");
  assert.equal(errors.length, 1);
});

test("same config twice reuses the service; changed config replaces it; stop cleans up", async () => {
  const mock = await startMock(0);
  const h = make();
  try {
    const cfg = { host: "127.0.0.1", port: mock.port, updateIntervalMs: 250 };
    h.socketNotificationReceived("STX_CONFIG", cfg);
    const first = h.service;
    assert.ok(first);
    h.socketNotificationReceived("STX_CONFIG", { ...cfg });
    assert.equal(h.service, first, "browser reload does not reconnect");
    assert.ok(h.sent.length >= 1, "resend produced an update");
    h.socketNotificationReceived("STX_CONFIG", { ...cfg, maxAircraft: 3 });
    assert.notEqual(h.service, first);
    assert.equal(first.stopped, true);
    h.socketNotificationReceived("OTHER", {});
  } finally {
    h.stop();
    await mock.close();
  }
  assert.equal(h.service, null);
});

test("monotonicNow advances with the monotonic clock and ignores wall-clock steps", async () => {
  const a = helper.monotonicNow();
  const realNow = Date.now;
  Date.now = () => realNow() + 3_600_000; // NTP steps the clock forward an hour
  try {
    await new Promise((r) => setTimeout(r, 30));
    const b = helper.monotonicNow();
    assert.ok(b - a >= 20 && b - a < 500, `advanced ${b - a} ms, not an hour`);
  } finally {
    Date.now = realNow;
  }
});
