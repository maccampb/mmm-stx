/**
 * MMM-stx V0.2.1 - in-memory table of live targets keyed by ICAO address.
 */
"use strict";

/**
 * True if `tail` is just the aircraft's registration (Stratux puts the
 * registration in `Tail` until it hears a callsign). Compared ignoring
 * hyphens and case, since the same registration appears as "X-TS05" and "XTS05".
 * @param {string} tail Tail text.
 * @param {string} reg Registration text.
 * @returns {boolean} True if they are the same registration.
 */
function sameReg(tail, reg) {
  const norm = (s) => s.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
  return tail !== "" && reg !== "" && norm(tail) === norm(reg);
}

/** Position fields retained when a message has no valid position. */
const KEEP_POSITION = ["lat", "lng", "extrapolated"];
/** Other fields: a missing (null) value in a new message keeps the old one. */
const KEEP_IF_NULL = ["alt", "speed", "track", "vvel", "squawk"];
/**
 * A message counts as out of order (older than what is held) only if its
 * implied time is this much earlier. Stratux `Age` is the age of the last
 * real fix, so for an extrapolated target `now - Age` barely moves and
 * jitters by a few milliseconds; that must not be mistaken for old data.
 */
const OUT_OF_ORDER_MS = 1000;

class TargetTable {
  /**
   * @param {function(): number} now Clock returning epoch milliseconds
   *   (injected for tests; the Pi and Stratux clocks may differ, so only
   *   this local clock plus the Stratux `Age` field is ever used).
   */
  constructor(now) {
    this.now = now;
    this.map = new Map();
  }

  /**
   * Insert or update a target. Targets are sticky:
   * - `seenAt` (last heard) only moves forward;
   * - a message without a valid position keeps the last known position, so
   *   an aircraft does not vanish between position updates;
   * - `posAt` records when the position was last refreshed, and drives both
   *   dimming and removal (see expire()).
   * `tail` and `reg` are kept when the new message has them empty, and a
   * known callsign is not replaced by the bare registration.
   * @param {object} target Normalised target from parseTraffic().
   */
  update(target) {
    const prev = this.map.get(target.icao);
    const heardAt = this.now() - target.age * 1000;
    const m = { ...target, seenAt: heardAt, posAt: target.positionValid ? heardAt : null };
    if (prev) {
      if (!m.reg) m.reg = prev.reg;
      // A known callsign is never replaced by the bare registration.
      if (!m.tail || (prev.tail && !sameReg(prev.tail, m.reg) && sameReg(m.tail, m.reg))) m.tail = prev.tail;
      m.seenAt = Math.max(prev.seenAt, heardAt);
      // An out-of-order older message must not replace newer values.
      const older = heardAt < prev.seenAt - OUT_OF_ORDER_MS;
      for (const k of KEEP_IF_NULL) if (m[k] === null || (older && prev[k] !== null)) m[k] = prev[k];
      if (older) m.onGround = prev.onGround;
      if (m.positionValid) {
        if (prev.positionValid && heardAt < prev.posAt - OUT_OF_ORDER_MS) {
          for (const k of KEEP_POSITION) m[k] = prev[k];
        }
        m.posAt = Math.max(prev.posAt ?? heardAt, heardAt);
      } else if (prev.positionValid) {
        for (const k of KEEP_POSITION) m[k] = prev[k];
        m.positionValid = true;
        m.posAt = prev.posAt;
      }
    }
    this.map.set(target.icao, m);
  }

  /**
   * Remove targets whose last good position (or, if they never had one,
   * last message) is older than the stale window.
   * @param {number} staleSeconds Maximum age in seconds.
   * @returns {number} Number removed.
   */
  expire(staleSeconds) {
    const cutoff = this.now() - staleSeconds * 1000;
    let removed = 0;
    for (const [icao, t] of this.map) {
      if ((t.posAt ?? t.seenAt) < cutoff) {
        this.map.delete(icao);
        removed++;
      }
    }
    return removed;
  }

  /**
   * @returns {object[]} Snapshot of all targets, each with `posAgeS`, the
   *   seconds since its position was last refreshed.
   */
  list() {
    const now = this.now();
    return [...this.map.values()].map((t) => ({ ...t, posAgeS: (now - (t.posAt ?? t.seenAt)) / 1000 }));
  }

  /** Remove every target. */
  clear() {
    this.map.clear();
  }
}

module.exports = { TargetTable };
