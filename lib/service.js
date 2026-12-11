/**
 * MMM-stx V0.2.1 - Stratux connection service.
 *
 * Owns the two WebSocket connections (/traffic and /situation), reconnect
 * with capped backoff, a liveness watchdog on /situation, a stall check on
 * /traffic, the target table and the periodic display update. Everything
 * environmental (WebSocket class, clock, timers) is injected so it can be
 * driven by tests.
 */
"use strict";

const { parseTraffic, parseSituation, cleanText } = require("./parse");
const { TargetTable } = require("./table");
const { ReferencePoint } = require("./reference");
const { buildRows } = require("./rows");

const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 30000;
const WATCHDOG_MS = 2000;
const STREAMS = ["traffic", "situation"];
/** Stratux versions this module has been verified against. */
const TESTED_STRATUX_VERSIONS = ["0.5.0"];
/** Messages of one stream that must all be unrecognised before we warn. */
const SHAPE_WARN_AFTER = 20;
/** Footer wording for each reference-point source. */
const REF_LABELS = { gps: "from GPS", home: "from home", none: "no reference" };
/** Give up a connect/handshake after this long so a dead host shows "offline" promptly. */
const HANDSHAKE_TIMEOUT_MS = 5000;
/** Largest WebSocket frame accepted (real messages are about 1-2 KB). */
const MAX_FRAME_BYTES = 64 * 1024;
/**
 * /traffic silent this long while /situation is live triggers a /getStatus
 * check; if Stratux reports tracked targets, /traffic is stalled and is
 * reconnected. Also the minimum gap between two such checks.
 */
const TRAFFIC_SILENT_MS = 60000;
/** Repeated stall reconnects with no traffic after them double the wait up to 2^this (32 min). */
const STALL_BACKOFF_MAX_EXP = 5;
/** /getStatus fields counting targets Stratux is tracking (one per receiver). */
const TRACKING_FIELDS = ["ES_traffic_targets_tracking", "UAT_traffic_targets_tracking"];

class StratuxService {
  /**
   * @param {object} opts Options.
   * @param {object} opts.config Validated config (lib/config.js).
   * @param {Function} opts.WebSocket WebSocket constructor (the `ws` package).
   * @param {function(): number} opts.now Clock, epoch milliseconds.
   * @param {object} opts.timers {setTimeout, clearTimeout, setInterval, clearInterval}.
   * @param {function(object): void} opts.onUpdate Called with each new display payload.
   * @param {function(string): void} [opts.log] Logger.
   * @param {function(string): Promise<object>} [opts.fetchJson] HTTP JSON GET
   *   used for the one-off Stratux version check (omit to skip the check).
   */
  constructor(opts) {
    this.cfg = opts.config;
    this.WebSocket = opts.WebSocket;
    this.now = opts.now;
    this.timers = opts.timers;
    this.onUpdate = opts.onUpdate;
    this.log = opts.log || (() => {});
    this.fetchJson = opts.fetchJson || null;
    this.shape = { traffic: { total: 0, ok: 0 }, situation: { total: 0, ok: 0 } };
    this.shapeWarned = new Set();
    this.table = new TargetTable(this.now);
    this.ref = new ReferencePoint(this.cfg, this.now);
    this.stopped = true;
    this.everFailed = false;
    this.lastSituationAt = 0;
    this.lastTrafficAt = 0;
    this.lastTrafficCheckAt = 0;
    this.trafficCheckBusy = false;
    this.trafficCheckStartedAt = 0;
    this.trafficCheckId = 0;
    this.stallStrikes = 0;
    this.held = new Set();
    this.lastJson = null;
    this.lastPayload = null;
    this.streams = {};
    for (const name of STREAMS) this.streams[name] = { name, ws: null, open: false, timer: null, attempt: 0 };
    this.tickTimer = null;
    this.watchdogTimer = null;
  }

  /** Connect both streams and start the update and watchdog timers. */
  start() {
    if (!this.stopped) return;
    this.stopped = false;
    for (const name of STREAMS) this.connect(name);
    this.tickTimer = this.timers.setInterval(() => this.tick(), this.cfg.updateIntervalMs);
    this.watchdogTimer = this.timers.setInterval(() => this.watchdog(), WATCHDOG_MS);
  }

  /** Close everything and cancel all timers. Safe to call repeatedly. */
  stop() {
    this.stopped = true;
    this.timers.clearInterval(this.tickTimer);
    this.timers.clearInterval(this.watchdogTimer);
    this.tickTimer = null;
    this.watchdogTimer = null;
    for (const s of Object.values(this.streams)) {
      this.timers.clearTimeout(s.timer);
      s.timer = null;
      const ws = s.ws;
      s.ws = null;
      s.open = false;
      if (ws) {
        try { ws.terminate(); } catch { /* already closed */ }
      }
    }
    this.table.clear();
  }

  /**
   * Open one stream.
   * @param {string} name "traffic" or "situation".
   */
  connect(name) {
    if (this.stopped) return;
    const s = this.streams[name];
    const url = `ws://${this.cfg.host}:${this.cfg.port}/${name}`;
    let ws;
    try {
      ws = new this.WebSocket(url, { handshakeTimeout: HANDSHAKE_TIMEOUT_MS, maxPayload: MAX_FRAME_BYTES });
    } catch (e) {
      this.log(`${name}: cannot create socket: ${e.message}`);
      this.everFailed = true;
      this.scheduleReconnect(name);
      return;
    }
    s.ws = ws;
    ws.on("open", () => {
      if (s.ws !== ws) return;
      s.open = true;
      s.attempt = 0;
      this.shape[name] = { total: 0, ok: 0 };
      this.shapeWarned.delete(name);
      if (name === "situation") {
        this.lastSituationAt = this.now();
        this.checkVersion();
      } else {
        this.lastTrafficAt = this.now();
        this.lastTrafficCheckAt = 0;
      }
      this.log(`${name}: connected`);
    });
    ws.on("message", (data) => {
      if (s.ws !== ws) return;
      if (name === "traffic") {
        this.lastTrafficAt = this.now();
        this.stallStrikes = 0;
        const t = parseTraffic(data);
        this.noteShape("traffic", t !== null && t.recognised);
        if (t) this.table.update(t);
      } else {
        this.lastSituationAt = this.now();
        const sit = parseSituation(data);
        this.noteShape("situation", sit !== null && sit.recognised);
        if (sit) this.ref.observe(sit);
      }
    });
    ws.on("error", (e) => {
      if (s.ws === ws) this.log(`${name}: ${e && e.message}`);
    });
    ws.on("close", (code) => {
      if (s.ws !== ws) return;
      // Only an established connection dropping is logged; a failed connect
      // attempt already logs its error.
      if (s.open) this.log(`${name}: closed${typeof code === "number" ? ` (code ${code})` : ""}`);
      s.ws = null;
      s.open = false;
      this.everFailed = true;
      if (name === "traffic") this.table.clear();
      this.scheduleReconnect(name);
    });
  }

  /**
   * Schedule one reconnect for a stream (idempotent: error and close both
   * fire on a failure but only one timer is ever pending).
   * @param {string} name Stream name.
   */
  scheduleReconnect(name) {
    const s = this.streams[name];
    if (this.stopped || s.timer) return;
    const delay = Math.min(BACKOFF_BASE_MS * 2 ** s.attempt, BACKOFF_MAX_MS);
    s.attempt++;
    s.timer = this.timers.setTimeout(() => {
      s.timer = null;
      this.connect(name);
    }, delay);
  }

  /**
   * Count whether a message had the expected fields.
   * @param {string} name Stream name.
   * @param {boolean} ok True if the message was recognised.
   */
  noteShape(name, ok) {
    const c = this.shape[name];
    c.total++;
    if (ok) c.ok++;
  }

  /**
   * @returns {string|null} A warning if a stream keeps delivering messages
   *   without the expected fields (Stratux data format not understood).
   */
  shapeWarning() {
    const bad = STREAMS.filter((n) => this.shape[n].total >= SHAPE_WARN_AFTER && this.shape[n].ok === 0);
    for (const n of bad) {
      if (!this.shapeWarned.has(n)) {
        this.shapeWarned.add(n);
        this.log(`${n}: ${this.shape[n].total} messages, none with the expected fields; unrecognised Stratux data format`);
      }
    }
    return bad.length ? `Unrecognised Stratux data (${bad.join(", ")}) - see log; check Stratux version` : null;
  }

  /** @returns {string} Stratux address for display: host, plus :port unless 80. */
  serverLabel() {
    return this.cfg.port === 80 ? this.cfg.host : `${this.cfg.host}:${this.cfg.port}`;
  }

  /** One-off Stratux version check via /getStatus; logs only, never throws. */
  checkVersion() {
    if (!this.fetchJson) return;
    const url = `http://${this.cfg.host}:${this.cfg.port}/getStatus`;
    Promise.resolve()
      .then(() => this.fetchJson(url))
      .then((status) => {
        const v = status && typeof status.Version === "string" ? cleanText(status.Version, 20) : null;
        if (v === null) this.log("version check: /getStatus has no Version field");
        else if (TESTED_STRATUX_VERSIONS.includes(v)) this.log(`Stratux version ${v}`);
        else this.log(`WARNING Stratux version ${v}; tested with ${TESTED_STRATUX_VERSIONS.join(", ")}`);
      })
      .catch((e) => this.log(`version check failed: ${e.message}`));
  }

  /**
   * Liveness: /situation arrives several times a second, so silence on it
   * means a dead (possibly half-open) link. /traffic can be legitimately
   * silent and is not used for this.
   */
  watchdog() {
    const sit = this.streams.situation;
    const silent = this.now() - this.lastSituationAt > this.cfg.livenessSeconds * 1000;
    if (sit.open && silent) {
      this.log("situation: no data, resetting connections");
      for (const s of Object.values(this.streams)) {
        if (s.ws) {
          try { s.ws.terminate(); } catch { /* ignore */ }
        }
      }
      return;
    }
    this.checkTrafficStall();
  }

  /**
   * Stall check for /traffic. Its silence is normal with no aircraft about,
   * so after TRAFFIC_SILENT_MS of silence (with /situation live) ask
   * /getStatus whether Stratux is tracking anything; if it is, /traffic has
   * stalled without closing (most likely cause of hours of "No aircraft"
   * while Stratux tracked 9 targets), so reconnect it. The wait doubles
   * after each stall reconnect that brings no traffic (in case Stratux counts
   * targets it never sends), up to 2^STALL_BACKOFF_MAX_EXP times, and resets
   * on the first /traffic message. A check that has not settled after
   * TRAFFIC_SILENT_MS is abandoned. Never throws.
   */
  checkTrafficStall() {
    const tr = this.streams.traffic;
    const now = this.now();
    if (!this.fetchJson || !tr.open || !this.streams.situation.open) return;
    if (this.trafficCheckBusy && now - this.trafficCheckStartedAt < TRAFFIC_SILENT_MS) return;
    const waitMs = TRAFFIC_SILENT_MS * 2 ** Math.min(this.stallStrikes, STALL_BACKOFF_MAX_EXP);
    if (now - this.lastTrafficAt < waitMs || now - this.lastTrafficCheckAt < TRAFFIC_SILENT_MS) return;
    const checkId = ++this.trafficCheckId;
    this.trafficCheckBusy = true;
    this.trafficCheckStartedAt = now;
    this.lastTrafficCheckAt = now;
    const ws = tr.ws;
    const url = `http://${this.cfg.host}:${this.cfg.port}/getStatus`;
    Promise.resolve()
      .then(() => this.fetchJson(url))
      .then((status) => {
        const tracking = TRACKING_FIELDS.reduce((n, k) => {
          const v = status && status[k];
          return n + (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0);
        }, 0);
        if (checkId !== this.trafficCheckId) return;
        const stillSilent = this.now() - this.lastTrafficAt >= waitMs;
        if (tracking > 0 && stillSilent && !this.stopped && tr.ws === ws && ws) {
          this.log(`traffic: no data for ${Math.round((this.now() - this.lastTrafficAt) / 1000)} s while Stratux tracks ${Math.round(tracking)} targets, reconnecting`);
          this.stallStrikes++;
          try { ws.terminate(); } catch { /* ignore */ }
        }
      })
      .catch((e) => { if (checkId === this.trafficCheckId) this.log(`traffic check failed: ${e.message}`); })
      .finally(() => { if (checkId === this.trafficCheckId) this.trafficCheckBusy = false; });
  }

  /** @returns {"online"|"connecting"|"offline"} Connection status. */
  status() {
    if (this.streams.traffic.open && this.streams.situation.open) return "online";
    return this.everFailed ? "offline" : "connecting";
  }

  /**
   * Build the current display payload.
   * @returns {object} {status, ref, columns, rows, total}.
   */
  buildPayload() {
    const status = this.status();
    const sitLive = this.streams.situation.open &&
      this.now() - this.lastSituationAt <= this.cfg.livenessSeconds * 1000;
    if (!sitLive) this.ref.observe({ valid: false, lat: null, lng: null });
    this.table.expire(this.cfg.staleSeconds);
    const ref = this.ref.current();
    const { passed, ...built } = buildRows(status === "online" ? this.table.list() : [], ref, this.cfg, this.held);
    this.held = passed;
    return { status, refSource: ref.source, refLabel: REF_LABELS[ref.source], server: this.serverLabel(), warning: this.shapeWarning(), ...built };
  }

  /** Periodic update: emit the payload if it changed. */
  tick() {
    if (this.stopped) return;
    this.lastPayload = this.buildPayload();
    const json = JSON.stringify(this.lastPayload);
    if (json !== this.lastJson) {
      this.lastJson = json;
      this.onUpdate(this.lastPayload);
    }
  }

  /** Re-emit the current payload (used when a browser reloads). */
  resend() {
    if (this.stopped) return;
    this.lastPayload = this.buildPayload();
    this.lastJson = JSON.stringify(this.lastPayload);
    this.onUpdate(this.lastPayload);
  }
}

module.exports = { StratuxService, TESTED_STRATUX_VERSIONS };
