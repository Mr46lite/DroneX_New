/* Supplier and coordinator mixin mirroring backend/sim_suppliers.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.suppliers = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  return {
    _stepSupplier(d) {
      if (d.status === "charging") { this._charge(d); return; }
      if (d.status === "idle") {
        if (d.deliveries.length === 0) return;
        this._startDelivery(d);
        if (d.status !== "delivering") return;
      }
      this._drain(d);
      if (d.status !== "returning" && d.battery <= this.p.low_battery) this._recall(d);
      if (d.status === "returning") { this._flyHome(d); return; }
      if (d.dwell > 0) {
        d.dwell -= 1;
        if (d.dwell === 0) this._deliver(d);
        return;
      }
      if (d.move(this.p.speed * this.p.supplier_factor)) d.dwell = this.p.deliver_dwell;
    },

    _startDelivery(d) {
      while (d.deliveries.length) {
        const zoneId = d.deliveries.shift();
        const z = this.zmap.get(zoneId);
        if (!z || z.aided) continue;
        const route = this._route([d.lat, d.lng], zoneId);
        if (route) {
          d.target = zoneId; d.waypoints = route; d.dwell = 0; d.status = "delivering";
          return;
        }
        this.say(`${d.id} cannot reach ${zoneId}, delivery dropped`);
      }
    },

    _deliver(d) {
      const zoneId = d.target;
      this.zmap.get(zoneId).aided = true;
      const i = this.survivorZones.indexOf(zoneId);
      if (i >= 0) this.survivorZones.splice(i, 1);
      this.say(`${d.id} delivered aid to ${zoneId}`);
      d.target = null;
      d.status = "idle";
      this._startDelivery(d);
      if (d.status !== "delivering") this._sendHome(d);
    },

    _propose(supplier, zoneId) {
      const p = this.coord.propose(supplier.id, "deliver", zoneId, `Survivor found in ${zoneId}`);
      this.say(`Coordinator proposes ${p.id}: ${supplier.id} delivers aid to ${zoneId}`);
    },

    _requestAid(zoneId) {
      const sup = this.coord.pickSupplier(this.drones, this._pos(zoneId), this.p.low_battery);
      if (sup === null) {
        this.coord.waiting.push(zoneId);
        this.say(`No supplier available for ${zoneId}, will propose when one is ready`);
        return;
      }
      this._propose(sup, zoneId);
    },

    _flushWaiting() {
      for (const zoneId of [...this.coord.waiting]) {
        const sup = this.coord.pickSupplier(this.drones, this._pos(zoneId), this.p.low_battery);
        if (sup !== null) {
          this.coord.waiting.splice(this.coord.waiting.indexOf(zoneId), 1);
          this._propose(sup, zoneId);
        }
      }
    },

    _flushBacklog() {
      for (const zoneId of [...this.backlog]) {
        const sup = this.coord.pickSupplier(this.drones, this._pos(zoneId), this.p.low_battery);
        if (sup !== null) {
          this.backlog.splice(this.backlog.indexOf(zoneId), 1);
          sup.deliveries.push(zoneId);
        }
      }
    },

    _deliveryAssigned(zoneId) {
      if (this.backlog.includes(zoneId)) return true;
      return this.drones.some((d) =>
        d.type === "supplier" && (d.target === zoneId || d.deliveries.includes(zoneId)));
    },

    _dispatch(zoneId, preferred) {
      if (this._deliveryAssigned(zoneId)) {
        this.say(`${zoneId} already has a delivery assigned, skipping duplicate`);
        return;
      }
      const low = this.p.low_battery;
      let d = preferred ? this._drone(preferred) : null;
      if (d === null || d.type !== "supplier" || (d.status !== "idle" && d.status !== "delivering") || d.battery <= low) {
        d = this.coord.pickSupplier(this.drones, this._pos(zoneId), low);
      }
      if (d === null) {
        this.backlog.push(zoneId);
        this.say(`No supplier free, delivery to ${zoneId} is queued`);
      } else {
        d.deliveries.push(zoneId);
      }
    },

    _execute(p) {
      this.coord.remove(p.id);
      const verb = p.overridden ? "overridden" : "approved";
      this.say(`Commander ${verb} ${p.id}: ${p.drone_id} -> ${p.target_zone}`);
      this._dispatch(p.target_zone, p.drone_id);
    },
  };
});
