/* Drone and Coordinator classes mirroring backend/agents.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./engine-geom.js"));
  } else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.agents = factory(root.DroneXParts.geom);
  }
})(typeof self !== "undefined" ? self : this, function (geom) {
  "use strict";

  const { getDistance } = geom;

  class Drone {
    constructor(id, type, base) {
      this.id = id;
      this.type = type;
      this.lat = base[0];
      this.lng = base[1];
      this.battery = 100.0;
      this.status = "idle";
      this.target = null;
      this.waypoints = [];
      this.dwell = 0;
      this.deliveries = [];
    }
    move(speed) {
      if (this.waypoints.length === 0) return true;
      const tlat = this.waypoints[0][0], tlng = this.waypoints[0][1];
      const dist = getDistance([this.lat, this.lng], [tlat, tlng]);
      if (dist <= speed) {
        this.lat = tlat;
        this.lng = tlng;
        this.waypoints.shift();
        return this.waypoints.length === 0;
      }
      this.lat += (tlat - this.lat) / dist * speed;
      this.lng += (tlng - this.lng) / dist * speed;
      return false;
    }
  }

  class Coordinator {
    constructor() { this.pending = []; this.waiting = []; this._counter = 0; }
    propose(droneId, action, targetZone, reason) {
      this._counter += 1;
      const p = { id: "P" + this._counter, drone_id: droneId, action, target_zone: targetZone, reason };
      this.pending.push(p);
      return p;
    }
    get(id) { return this.pending.find((p) => p.id === id) || null; }
    remove(id) { this.pending = this.pending.filter((p) => p.id !== id); }
    pickSupplier(drones, position, lowBattery) {
      const usable = drones.filter((d) => d.type === "supplier" &&
        (d.status === "idle" || d.status === "delivering") && d.battery > lowBattery);
      const reserved = new Set(this.pending.map((p) => p.drone_id));
      const free = usable.filter((d) => d.status === "idle" && d.deliveries.length === 0 && !reserved.has(d.id));
      const pool = free.length ? free : usable;
      if (!pool.length) return null;
      let best = pool[0];
      let bestDist = getDistance([best.lat, best.lng], position);
      for (const d of pool.slice(1)) {
        const dist = getDistance([d.lat, d.lng], position);
        if (dist < bestDist) { best = d; bestDist = dist; }
      }
      return best;
    }
  }

  return { Drone, Coordinator };
});
