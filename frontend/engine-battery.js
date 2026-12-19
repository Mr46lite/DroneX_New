/* Battery and return-to-base mixin mirroring backend/sim_battery.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./engine-geom.js"));
  } else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.battery = factory(root.DroneXParts.geom);
  }
})(typeof self !== "undefined" ? self : this, function (geom) {
  "use strict";

  const { BASE } = geom;

  return {
    _drain(d) {
      d.battery = Math.max(0.0, d.battery - this.p.drain * this.data.weather[this.weather]);
    },

    _charge(d) {
      d.battery = Math.min(100.0, d.battery + this.p.charge);
      if (d.battery >= 100.0) {
        d.status = "idle";
        this.say(`${d.id} fully charged`);
      }
    },

    _recall(d) {
      this.say(`${d.id} low battery (${Math.floor(d.battery)}%), returning to base`);
      if (d.type === "scanner") {
        let remaining = (d.target ? [d.target] : []).concat(this.queues.get(d.id));
        remaining = remaining.filter((z) => this.zmap.get(z).status === "unscanned");
        this.queues.set(d.id, []);
        d.target = null;
        d.dwell = 0;
        if (remaining.length) {
          const others = this._scanners().filter((o) => o.id !== d.id &&
            (o.status === "idle" || o.status === "deploying" || o.status === "scanning"));
          const heir = this._nearest(others, [d.lat, d.lng]);
          if (heir !== null) {
            this.queues.set(heir.id, this.queues.get(heir.id).concat(remaining));
            this.say(`${heir.id} takes over ${remaining.length} zones from ${d.id}`);
          } else {
            this.queues.set(d.id, remaining);
            this.say(`No scanner free, ${d.id} keeps ${remaining.length} zones for later`);
          }
        }
      } else {
        const zones = (d.target ? [d.target] : []).concat(d.deliveries);
        d.deliveries = [];
        d.target = null;
        d.dwell = 0;
        d.status = "returning";
        for (const zoneId of zones) this._dispatch(zoneId, null);
      }
      this._sendHome(d);
    },

    _sendHome(d) {
      d.target = null;
      d.dwell = 0;
      d.status = "returning";
      const route = this._route([d.lat, d.lng], BASE);
      d.waypoints = route ? route : [[this.base[0], this.base[1]]];
    },

    _flyHome(d) {
      if (d.move(this.p.speed * this.p.return_factor)) {
        d.lat = this.base[0];
        d.lng = this.base[1];
        d.waypoints = [];
        if (d.battery < 100.0) {
          d.status = "charging";
          this.say(`${d.id} landed, charging`);
        } else {
          d.status = "idle";
        }
      }
    },
  };
});
