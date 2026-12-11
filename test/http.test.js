/**
 * MMM-stx V0.2.0 - fetchJson tests against the mock Stratux HTTP endpoint.
 */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { fetchJson } = require("../lib/http");
const { startMock } = require("./mock-stratux");

test("fetchJson: ok, 404, refused, and bad JSON", async () => {
  const mock = await startMock(0, { version: "0.5.0" });
  try {
    assert.deepEqual(await fetchJson(`http://127.0.0.1:${mock.port}/getStatus`), { Version: "0.5.0" });
    await assert.rejects(fetchJson(`http://127.0.0.1:${mock.port}/missing`), /HTTP 404/);
  } finally {
    await mock.close();
  }
  await assert.rejects(fetchJson(`http://127.0.0.1:${mock.port}/getStatus`, 1000), /ECONNREFUSED|timeout/);
});

test("fetchJson: invalid JSON body is rejected", async () => {
  const http = require("node:http");
  const server = http.createServer((req, res) => res.end("<html>nope</html>"));
  await new Promise((r) => server.listen(0, r));
  try {
    await assert.rejects(fetchJson(`http://127.0.0.1:${server.address().port}/x`), /invalid JSON/);
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
});

test("fetchJson: oversize body and timeout are rejected", async () => {
  const http = require("node:http");
  const big = http.createServer((req, res) => {
    res.setHeader("content-type", "application/json");
    res.write('{"x":"' + "a".repeat(1024 * 1024 + 10));
    res.end('"}');
  });
  const slow = http.createServer(() => { /* never answers */ });
  await Promise.all([new Promise((r) => big.listen(0, r)), new Promise((r) => slow.listen(0, r))]);
  try {
    await assert.rejects(fetchJson(`http://127.0.0.1:${big.address().port}/x`, 2000), /too large|socket hang up|aborted/);
    await assert.rejects(fetchJson(`http://127.0.0.1:${slow.address().port}/x`, 150), /timeout/);
  } finally {
    big.closeAllConnections();
    slow.closeAllConnections();
    await Promise.all([new Promise((r) => big.close(r)), new Promise((r) => slow.close(r))]);
  }
});
