/**
 * MMM-stx V0.2.1 - browser module tests: getDom is run against a tiny DOM
 * stub (MagicMirror's `Module` and the browser `document` do not exist in
 * Node). Checks the states, the merged "no position" cell, and that
 * hostile text is only ever set as textContent.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

/** Minimal element: tag, className, textContent, colSpan, children. */
class El {
  constructor(tag) {
    this.tag = tag;
    this.className = "";
    this.textContent = "";
    this.colSpan = 1;
    this.children = [];
  }

  appendChild(c) {
    this.children.push(c);
    return c;
  }

  /** @returns {El[]} This element and all descendants. */
  all() {
    return [this, ...this.children.flatMap((c) => c.all())];
  }
}

let def = null;
global.document = { createElement: (t) => new El(t) };
global.Module = { register: (name, d) => { def = d; } };
require("../MMM-stx.js");

/**
 * Build a module instance holding `data`.
 * @param {object} data Payload as sent by node_helper.
 * @returns {object} Module with getDom().
 */
function instance(data) {
  const m = Object.create(def);
  m.data_ = data;
  return m;
}

const columns = [{ id: "callsign", label: "Flight" }, { id: "dist", label: "Dist nm" }, { id: "bearing", label: "BRG" }];
const base = { status: "online", columns, total: 1, refLabel: "from GPS", server: "10.0.0.5", warning: null };

test("module: states render the right message", () => {
  const text = (d) => instance(d).getDom().all().map((e) => e.textContent).join("|");
  assert.match(text({ status: "connecting", rows: [] }), /Connecting to Stratux/);
  assert.match(text({ status: "offline", rows: [] }), /Stratux offline/);
  assert.match(text({ status: "config-error", message: "bad host", rows: [] }), /MMM-stx config: bad host/);
  assert.match(text({ ...base, rows: [], total: 0 }), /No aircraft/);
});

test("module: footer shows shown/total, reference and Stratux IP", () => {
  const row = { cells: { callsign: "ABC1", dist: "1.0", bearing: "090°" }, dim: false, extrapolated: false, noPosition: false };
  const dom = instance({ ...base, rows: [row], total: 3 }).getDom();
  const foot = dom.all().find((e) => e.className.includes("stx-foot"));
  assert.equal(foot.textContent, "1/3 aircraft · from GPS · Stratux IP: 10.0.0.5");
});

test("module: hostile callsign is plain text, never markup", () => {
  const evil = '<img src=x onerror=alert(1)>';
  const row = { cells: { callsign: evil, dist: "1.0", bearing: "090°" }, dim: false, extrapolated: false, noPosition: false };
  const dom = instance({ ...base, rows: [row] }).getDom();
  const cell = dom.all().find((e) => e.tag === "td" && e.textContent === evil);
  assert.ok(cell, "set via textContent");
  assert.ok(dom.all().every((e) => e.tag !== "img"), "no element was created from the text");
});

test("module: no-position cell merges adjacent dist/bearing, wherever they are", () => {
  const nopos = (cols) => {
    const cells = { callsign: "X", dist: "no position", bearing: "no position" };
    return instance({ ...base, columns: cols, rows: [{ cells, noPosition: true, dim: false, extrapolated: false }] }).getDom();
  };
  const tds = (dom) => dom.all().filter((e) => e.tag === "td");
  let t = tds(nopos(columns));
  assert.equal(t.length, 2);
  assert.equal(t[1].colSpan, 2);
  assert.ok(t[1].className.includes("stx-nopos"));
  const apart = [columns[1], columns[0], columns[2]];
  t = tds(nopos(apart));
  assert.deepEqual(t.map((e) => e.colSpan), [1, 1, 1]);
  assert.equal(t.length, 3);
});

test("module: dim and extrapolated rows get their classes; warning line shows", () => {
  const row = { cells: { callsign: "A", dist: "1", bearing: "1°" }, dim: true, extrapolated: true, noPosition: false };
  const dom = instance({ ...base, rows: [row], warning: "check format" }).getDom();
  const tr = dom.all().find((e) => e.tag === "tr" && e.className.includes("stx-dim"));
  assert.ok(tr.className.includes("stx-extrapolated"));
  assert.ok(dom.all().some((e) => e.className.includes("stx-warn") && e.textContent === "check format"));
});
