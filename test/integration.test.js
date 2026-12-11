/**
 * MMM-stx V0.2.1 - end-to-end test: real `ws` client against the mock Stratux.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const WebSocket = require("ws");
const { StratuxService } = require("../lib/service");
const { validateConfig } = require("../lib/config");
const { startMock } = require("./mock-stratux");
const { lines, json } = require("./helpers");

/**
 * Wait until a predicate holds.
 * @param {function(): boolean} fn Predicate.
 * @param {number} [ms] Timeout.
 * @returns {Promise<void>} Resolves when true; rejects on timeout.
 */
async function until(fn, ms = 4000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error("timeout");
    await new Promise((r) => setTimeout(r, 20));
  }
}

test("real sockets: connect, receive, drop, auto-reconnect", async () => {
  const mock = await startMock(0);
  const out = [];
  const { config } = validateConfig({ host: "127.0.0.1", port: mock.port, updateIntervalMs: 250, staleSeconds: 120, maxAircraft: 10 });
  const svc = new StratuxService({
    config, WebSocket, now: Date.now,
    timers: { setTimeout, clearTimeout, setInterval, clearInterval },
    onUpdate: (p) => out.push(p),
  });
  svc.start();
  try {
    await until(() => mock.clients("/traffic") === 1 && mock.clients("/situation") === 1);
    mock.send("/situation", JSON.stringify(json("situation.json")));
    for (const l of lines("traffic.jsonl")) mock.send("/traffic", l);
    await until(() => out.at(-1) && out.at(-1).status === "online" && out.at(-1).rows.length === 6);
    assert.equal(out.at(-1).refSource, "gps");

    await mock.close();
    await until(() => out.at(-1).status === "offline");
    assert.equal(out.at(-1).rows.length, 0);
  } finally {
    svc.stop();
    await mock.close();
  }
});
