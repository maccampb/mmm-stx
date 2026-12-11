/**
 * MMM-stx V0.2.1 - minimal JSON GET over plain HTTP (Node built-in only).
 */
"use strict";

const http = require("node:http");

const MAX_BYTES = 1024 * 1024;

/**
 * GET a URL and parse the body as JSON.
 * @param {string} url Plain http:// URL.
 * @param {number} [timeoutMs] Give up after this long: both an idle timeout
 *   and an overall deadline, so a server trickling bytes cannot hang it.
 * @returns {Promise<object>} Parsed JSON body.
 * @throws {Error} On network error, timeout, non-200 status, oversize or bad JSON.
 */
function fetchJson(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}`));
        return;
      }
      const chunks = [];
      let size = 0;
      res.on("data", (c) => {
        size += c.length;
        if (size > MAX_BYTES) {
          req.destroy(new Error("response too large"));
          return;
        }
        chunks.push(c);
      });
      res.on("end", () => {
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new Error("invalid JSON"));
        }
      });
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", reject);
    const deadline = setTimeout(() => req.destroy(new Error("timeout")), timeoutMs);
    req.on("close", () => clearTimeout(deadline));
  });
}

module.exports = { fetchJson };
