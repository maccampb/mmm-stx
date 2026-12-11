/**
 * MMM-stx V0.2.0 - mock Stratux server for tests and local development.
 *
 * Serves /traffic and /situation WebSockets like a real Stratux and replays
 * (or generates) messages. Usage as a script:
 *   node test/mock-stratux.js [port]
 * replays the synthetic fixtures in a loop (aircraft near the fixture
 * ownship position, which is fictional).
 */
"use strict";

const http = require("node:http");
const { WebSocketServer } = require("ws");
const { lines } = require("./helpers");

/**
 * Start a mock Stratux.
 * Also answers HTTP GET /getStatus with {"Version": opts.version}.
 * @param {number} [port] TCP port, 0 for any free port.
 * @param {{version?: string}} [opts] Mock options.
 * @returns {Promise<{port: number, send: Function, close: Function, clients: Function}>}
 *   send(path, string) broadcasts to clients on "/traffic" or "/situation".
 */
function startMock(port = 0, opts = {}) {
  const version = opts.version === undefined ? "0.5.0" : opts.version;
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      if (req.url === "/getStatus") {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(version === null ? {} : { Version: version }));
      } else {
        res.statusCode = 404;
        res.end("not found");
      }
    });
    const wss = new WebSocketServer({ server });
    server.listen(port, () => {
      resolve({
        port: server.address().port,
        send(pathName, data) {
          for (const c of wss.clients) if (c.stxPath === pathName && c.readyState === 1) c.send(data);
        },
        clients(pathName) {
          return [...wss.clients].filter((c) => c.stxPath === pathName).length;
        },
        close() {
          for (const c of wss.clients) c.terminate();
          server.closeAllConnections();
          return new Promise((r) => wss.close(() => server.close(r)));
        },
      });
    });
    wss.on("connection", (ws, req) => {
      ws.stxPath = req.url;
    });
  });
}

if (require.main === module) {
  const port = Number(process.argv[2] || 8080);
  startMock(port).then((m) => {
    const traffic = lines("traffic.jsonl");
    const situation = lines("situation.jsonl");
    let i = 0;
    setInterval(() => {
      m.send("/traffic", traffic[i % traffic.length]);
      m.send("/situation", situation[i % situation.length]);
      i++;
    }, 100);
    console.log(`mock Stratux on ws://localhost:${m.port}/traffic and /situation`);
  });
}

module.exports = { startMock };
