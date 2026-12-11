/**
 * MMM-stx V0.2.1 - reference point (ownship GPS, else fixed home) with
 * hysteresis so a flaky GPS does not flap the source.
 */
"use strict";

class ReferencePoint {
  /**
   * @param {{homeLat: number|null, homeLng: number|null, hysteresisSeconds: number}} cfg
   *   Validated config.
   * @param {function(): number} now Clock returning epoch milliseconds.
   */
  constructor(cfg, now) {
    this.home = cfg.homeLat !== null && cfg.homeLng !== null
      ? { lat: cfg.homeLat, lng: cfg.homeLng } : null;
    this.hystMs = cfg.hysteresisSeconds * 1000;
    this.now = now;
    this.state = null;
    this.pending = null;
    this.gps = null;
  }

  /**
   * Feed the latest GPS observation. The first observation, and any change
   * away from "none" (no usable reference), applies immediately; other
   * changes need to persist for the hysteresis period.
   * @param {{valid: boolean, lat: number|null, lng: number|null}} sit
   *   Parsed /situation result (use valid:false when the stream is silent).
   */
  observe(sit) {
    if (sit.valid) this.gps = { lat: sit.lat, lng: sit.lng };
    const desired = sit.valid ? "gps" : this.home ? "home" : "none";
    if (this.state === null || this.state === "none") {
      this.state = desired;
      this.pending = null;
      return;
    }
    if (desired === this.state) {
      this.pending = null;
      return;
    }
    const t = this.now();
    if (!this.pending || this.pending.to !== desired) this.pending = { to: desired, since: t };
    if (t - this.pending.since >= this.hystMs) {
      this.state = desired;
      this.pending = null;
    }
  }

  /**
   * @returns {{source: "gps"|"home"|"none", lat: number|null, lng: number|null}}
   *   Current reference point. If the source is "gps" the last good GPS
   *   position is used.
   */
  current() {
    if (this.state === "gps" && this.gps) return { source: "gps", ...this.gps };
    if (this.state === "home" || (this.state === "gps" && !this.gps)) {
      if (this.home) return { source: "home", ...this.home };
    }
    return { source: "none", lat: null, lng: null };
  }
}

module.exports = { ReferencePoint };
