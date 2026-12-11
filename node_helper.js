/**
 * MMM-stx V0.2.1 - MagicMirror node_helper.
 *
 * Thin wrapper: validates the config sent by the browser module and runs a
 * StratuxService. One Stratux connection per MagicMirror process; if several
 * MMM-stx instances are configured, the most recent config wins.
 *
 * Trust: the Stratux host/port come from whichever socket.io client sends
 * STX_CONFIG, i.e. anyone who can reach the MagicMirror port. Keep
 * `ipWhitelist` in MagicMirror's config restricted (see docs/USER_GUIDE.md).
 */
"use strict";

const NodeHelper = require("node_helper");
const WebSocket = require("ws");
const { validateConfig } = require("./lib/config");
const { StratuxService } = require("./lib/service");
const { fetchJson } = require("./lib/http");

// Wall-clock time can step (NTP sync after boot on a Pi with no RTC), which
// would age every target at once. Only relative ages are used, so count
// forward from a monotonic clock instead.
const WALL0 = Date.now();
const MONO0 = performance.now();

/** @returns {number} Epoch-like milliseconds that never steps. */
function monotonicNow() {
  return WALL0 + (performance.now() - MONO0);
}

module.exports = NodeHelper.create({
  /** Exposed for tests. */
  monotonicNow,

  /** Initialise helper state. */
  start() {
    this.service = null;
    this.configKey = null;
  },

  /** Stop the connection when MagicMirror shuts down. */
  stop() {
    if (this.service) this.service.stop();
    this.service = null;
  },

  /**
   * Handle messages from the browser module.
   * @param {string} notification Notification name.
   * @param {object} payload Notification payload.
   */
  socketNotificationReceived(notification, payload) {
    if (notification !== "STX_CONFIG") return;
    const key = JSON.stringify(payload);
    if (this.service && key === this.configKey) {
      this.service.resend();
      return;
    }
    if (this.service) this.service.stop();
    this.service = null;
    this.configKey = key;

    const { config, warnings, errors } = validateConfig(payload);
    for (const w of warnings) console.warn(`[MMM-stx] ${w}`);
    if (errors.length) {
      for (const e of errors) console.error(`[MMM-stx] ${e}`);
      this.sendSocketNotification("STX_DATA", {
        status: "config-error", message: errors.join("; "), columns: [], rows: [], total: 0,
      });
      return;
    }
    this.service = new StratuxService({
      config,
      WebSocket,
      fetchJson,
      now: monotonicNow,
      timers: { setTimeout, clearTimeout, setInterval, clearInterval },
      onUpdate: (data) => this.sendSocketNotification("STX_DATA", data),
      log: (m) => console.log(`[MMM-stx] ${m}`),
    });
    this.service.start();
  },
});
