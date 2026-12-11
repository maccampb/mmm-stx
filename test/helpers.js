/**
 * MMM-stx V0.2.1 - shared test helpers: fixtures, fake clock, fake WebSocket.
 */
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { EventEmitter } = require("node:events");

const FIXTURES = path.join(__dirname, "fixtures");

/**
 * Load a JSON-lines fixture as raw strings.
 * @param {string} name File name in test/fixtures.
 * @returns {string[]} One raw JSON string per line.
 */
function lines(name) {
  return fs.readFileSync(path.join(FIXTURES, name), "utf8").split("\n").filter(Boolean);
}

/**
 * Load a JSON fixture.
 * @param {string} name File name in test/fixtures.
 * @returns {object} Parsed JSON.
 */
function json(name) {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
}

/** Manual clock implementing now() and the four timer functions. */
class FakeClock {
  constructor() {
    this.t = 1_000_000;
    this.nextId = 1;
    this.jobs = new Map();
    this.now = () => this.t;
    this.timers = {
      setTimeout: (fn, ms) => this.add(fn, ms, false),
      setInterval: (fn, ms) => this.add(fn, ms, true),
      clearTimeout: (id) => this.jobs.delete(id),
      clearInterval: (id) => this.jobs.delete(id),
    };
  }

  /**
   * @param {Function} fn Callback.
   * @param {number} ms Delay or period.
   * @param {boolean} repeat Interval if true.
   * @returns {number} Timer id.
   */
  add(fn, ms, repeat) {
    const id = this.nextId++;
    this.jobs.set(id, { fn, ms, repeat, at: this.t + ms });
    return id;
  }

  /**
   * Advance time, running due timers in order.
   * @param {number} ms Milliseconds to advance.
   */
  advance(ms) {
    const end = this.t + ms;
    for (;;) {
      let nextId = null;
      for (const [id, j] of this.jobs) {
        if (j.at <= end && (nextId === null || j.at < this.jobs.get(nextId).at)) nextId = id;
      }
      if (nextId === null) break;
      const j = this.jobs.get(nextId);
      this.t = Math.max(this.t, j.at);
      if (j.repeat) j.at += j.ms;
      else this.jobs.delete(nextId);
      j.fn();
    }
    this.t = end;
  }

  /** @returns {number} Count of pending timers. */
  get pending() {
    return this.jobs.size;
  }
}

/** Minimal stand-in for a `ws` WebSocket client. */
class FakeWebSocket extends EventEmitter {
  /**
   * @param {string} url Connection URL.
   * @param {object} [options] Constructor options (recorded for tests).
   */
  constructor(url, options) {
    super();
    this.url = url;
    this.options = options;
    this.terminated = false;
    FakeWebSocket.instances.push(this);
  }

  /** Simulate the connection opening. */
  open() { this.emit("open"); }

  /** @param {string} data Simulate an incoming message. */
  receive(data) { this.emit("message", Buffer.from(data)); }

  /** Simulate a failure: error followed by close, as ws does. */
  fail() {
    this.emit("error", new Error("boom"));
    this.emit("close");
  }

  /** Like ws.terminate(): drops the connection and emits close. */
  terminate() {
    this.terminated = true;
    this.emit("close");
  }
}
FakeWebSocket.instances = [];

/**
 * Find the latest fake socket for a stream.
 * @param {string} name "traffic" or "situation".
 * @returns {FakeWebSocket} The newest matching instance.
 */
FakeWebSocket.latest = (name) =>
  [...FakeWebSocket.instances].reverse().find((w) => w.url.endsWith(`/${name}`));

module.exports = { lines, json, FakeClock, FakeWebSocket };
