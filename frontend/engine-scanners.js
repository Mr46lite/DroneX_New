/* Scanner drone behaviour mixin mirroring backend/sim_scanners.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.scanners = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  return {
    _stepScanner(d) {
      if (d.status === "charging") { this._charge(d); return; }
      if (d.status === "idle") {
        if (!this._takeWork(d)) return;
      }
      this._drain(d);
      if (d.status !== "returning" && d.battery <= this.p.low_battery) this._recall(d);
      if (d.status === "returning") { this._flyHome(d); return; }
      if (d.dwell > 0) {
        d.dwell -= 1;
        if (d.dwell === 0) this._finishScan(d);
        return;
      }
      if (d.move(this.p.speed)) {
        d.dwell = this.p.scan_dwell;
        d.status = "scanning";
      }
    },

    _takeWork(d) {
      if (this.queues.get(d.id).length === 0) this._rebalanceTo(d);
      return this._assignNext(d, true);
    },

    _rebalanceTo(d) {
      let donor = null;
      for (const other of this._scanners()) {
        if (other.id !== d.id && this.queues.get(other.id).length >= 2) {
          if (donor === null || this.queues.get(other.id).length > this.queues.get(donor.id).length) donor = other;
        }
      }
      if (donor === null) return;
      const q = this.queues.get(donor.id);
      const n = Math.floor(q.length / 2);
      this.queues.set(d.id, q.slice(q.length - n));
      this.queues.set(donor.id, q.slice(0, q.length - n));
      this.say(`${d.id} takes ${n} zones from ${donor.id}`);
    },

    _assignNext(d, fromBase) {
      let q = this.queues.get(d.id);
      for (;;) {
        q = q.filter((z) => this.zmap.get(z).status === "unscanned");
        this.queues.set(d.id, q);
        if (q.length === 0) { d.target = null; d.waypoints = []; return false; }
        const zoneId = q.shift();
        const route = this._route([d.lat, d.lng], zoneId);
        if (route) {
          d.target = zoneId; d.waypoints = route; d.dwell = 0;
          d.status = fromBase ? "deploying" : "scanning";
          return true;
        }
        this.say(`${d.id} cannot reach ${zoneId}, skipping it`);
      }
    },

    _nextOrHome(d) {
      if (!this._assignNext(d, false)) {
        this._rebalanceTo(d);
        if (!this._assignNext(d, false)) this._sendHome(d);
      }
    },

    _finishScan(d) {
      const zoneId = d.target;
      const z = this.zmap.get(zoneId);
      if (this.survivorZones.includes(zoneId)) {
        z.status = "survivor_found";
        this.say(`${d.id} found a survivor in ${zoneId}`);
        this._requestAid(zoneId);
      } else {
        z.status = "scanned";
      }
      d.target = null;
      this._nextOrHome(d);
    },
  };
});
