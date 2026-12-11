/**
 * MMM-stx V0.2.1 - MagicMirror module: live flight list from a Stratux.
 *
 * Browser side only builds DOM from display-ready rows sent by node_helper.
 * All text is inserted with textContent (callsigns come off the air).
 */
/* global Module */
Module.register("MMM-stx", {
  // Defaults live in lib/config.js (single source); node_helper validates.
  defaults: {},

  /** Send the config to the node_helper. */
  start() {
    this.data_ = { status: "connecting", columns: [], rows: [] };
    this.sendSocketNotification("STX_CONFIG", this.config);
  },

  /**
   * Title above the list. Defaults to "ADSB Traffic" when the module entry
   * has no `header`; set `header: ""` to hide it.
   * @returns {string} Header text.
   */
  getHeader() {
    return this.data.header === undefined ? "ADSB Traffic" : this.data.header;
  },

  /** @returns {string[]} Stylesheets. */
  getStyles() {
    return ["MMM-stx.css"];
  },

  /**
   * Receive display data from node_helper.
   * @param {string} notification Notification name.
   * @param {object} payload Display payload.
   */
  socketNotificationReceived(notification, payload) {
    if (notification !== "STX_DATA") return;
    this.data_ = payload;
    this.updateDom(0);
  },

  /**
   * Make an element with text.
   * @param {string} tag Tag name.
   * @param {string} cls Class name.
   * @param {string} text Text content.
   * @returns {HTMLElement} The element.
   */
  el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  },

  /** @returns {HTMLElement} The module DOM. */
  getDom() {
    const d = this.data_;
    const wrap = this.el("div", "stx");
    if (d.status === "config-error") {
      wrap.appendChild(this.el("div", "stx-msg stx-error", `MMM-stx config: ${d.message}`));
      return wrap;
    }
    const msg = { connecting: "Connecting to Stratux…", offline: "Stratux offline" }[d.status];
    if (msg) {
      wrap.appendChild(this.el("div", "stx-msg dimmed", msg));
      return wrap;
    }
    if (!d.rows.length) {
      wrap.appendChild(this.el("div", "stx-msg dimmed", "No aircraft"));
    } else {
      const table = this.el("table", "stx-table small");
      const head = this.el("tr", "stx-head dimmed");
      for (const c of d.columns) head.appendChild(this.el("th", `stx-${c.id}`, c.label));
      table.appendChild(head);
      for (const r of d.rows) {
        const tr = this.el("tr", [r.extrapolated ? "stx-extrapolated" : "", r.dim ? "stx-dim" : ""].join(" ").trim());
        const posCols = ["dist", "bearing"];
        for (let i = 0; i < d.columns.length; i++) {
          const c = d.columns[i];
          if (r.noPosition && posCols.includes(c.id)) {
            // Merge neighbouring distance/bearing cells into one "no position" cell.
            let span = 1;
            while (i + span < d.columns.length && posCols.includes(d.columns[i + span].id)) span++;
            const td = this.el("td", "stx-nopos", r.cells[c.id]);
            td.colSpan = span;
            tr.appendChild(td);
            i += span - 1;
          } else {
            tr.appendChild(this.el("td", `stx-${c.id}`, r.cells[c.id]));
          }
        }
        table.appendChild(tr);
      }
      wrap.appendChild(table);
    }
    if (d.warning) wrap.appendChild(this.el("div", "stx-msg stx-warn xsmall", d.warning));
    const foot = `${d.rows.length}/${d.total} aircraft · ${d.refLabel} · Stratux IP: ${d.server}`;
    wrap.appendChild(this.el("div", "stx-foot xsmall dimmed", foot));
    return wrap;
  },
});
