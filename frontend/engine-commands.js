/* Sweep cycle, command handling, and state export mirroring backend/sim_commands.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./engine-geom.js"));
  } else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.commands = factory(root.DroneXParts.geom);
  }
})(typeof self !== "undefined" ? self : this, function (geom) {
  "use strict";

  const { round6 } = geom;
  const LOG_SENT = 40;

  return {
    _checkCycle() {
      if (!this.complete) {
        const pending = new Set();
        for (const q of this.queues.values()) for (const z of q) pending.add(z);
        for (const d of this._scanners()) if (d.target) pending.add(d.target);
        if (this.zones.some((z) => z.status === "unscanned" && pending.has(z.id))) return;
        const skipped = this.zones.filter((z) => z.status === "unscanned").length;
        const blocked = this._blockedIds().length;
        this.complete = true;
        this.completeTick = this.tick;
        this.say(`Sweep ${this.cycle} complete (${blocked} blocked, ${skipped} unreachable), next sweep in ${this.p.sweep_pause}s`);
      } else if (this.tick - this.completeTick >= this.p.sweep_pause) {
        this._newCycle();
      }
    },

    _newCycle() {
      this.cycle += 1;
      this.complete = false;
      this.completeTick = null;
      for (const z of this.zones) {
        if (z.status === "scanned" || (z.status === "survivor_found" && z.aided)) {
          z.status = "unscanned";
          delete z.aided;
        }
      }
      this._buildQueues();
      this.say(`Sweep ${this.cycle} started`);
    },

    _applyOverride(p, zone) {
      if (typeof zone !== "string" || !this.zmap.has(zone)) {
        this.say(`Override rejected, unknown zone ${zone}`);
        return false;
      }
      if (this.zmap.get(zone).status === "blocked") {
        this.say(`Override rejected, ${zone} is blocked`);
        return false;
      }
      const oldZone = p.target_zone;
      p.target_zone = zone;
      p.overridden = true;
      this.coord.waiting = this.coord.waiting.filter((z) => z !== zone);
      this.backlog = this.backlog.filter((z) => z !== zone);
      if (oldZone !== zone) {
        const oz = this.zmap.get(oldZone);
        if (oz && oz.status === "survivor_found" && !oz.aided) {
          const assigned = this.drones.some((d) =>
            d.type === "supplier" && (d.target === oldZone || d.deliveries.includes(oldZone)));
          const pending = this.coord.pending.some((q) => q.target_zone === oldZone);
          const queued = this.coord.waiting.includes(oldZone) || this.backlog.includes(oldZone);
          if (!assigned && !pending && !queued) this.coord.waiting.push(oldZone);
        }
      }
      return true;
    },

    handleCommand(cmd) {
      const kind = cmd.type;
      if (kind === "approve" || kind === "override") {
        const p = this.coord.get(cmd.id);
        if (p === null) return;
        if (kind === "override" && !this._applyOverride(p, cmd.zone)) return;
        if (this.comms === "blackout") {
          p.queued = true;
          this.say(`BLACKOUT: ${kind} of ${p.id} queued until comms return`);
          return;
        }
        this._execute(p);
      } else if (kind === "block") {
        this._block(cmd.zone);
      } else if (kind === "clear_blocks") {
        this._clearBlocks();
      } else if (kind === "weather") {
        const value = cmd.value;
        if (Object.prototype.hasOwnProperty.call(this.data.weather, value)) {
          this.weather = value;
          this.say(`Weather set to ${value}, battery drain x${this.data.weather[value].toFixed(1)}`);
        }
      } else if (kind === "blackout") {
        this._startBlackout(this.p.blackout_length);
      } else if (kind === "add_drone") {
        this._addDrone(cmd.drone_type);
      } else if (kind === "remove_drone") {
        this._removeDrone(cmd.drone_type);
      } else if (kind === "randomize_survivors") {
        this._randomizeSurvivors(cmd);
      } else if (kind === "reset") {
        this.reset();
      }
    },

    getState() {
      const drones = this.drones.map((d) => ({
        id: d.id, type: d.type, lat: round6(d.lat), lng: round6(d.lng),
        battery: Math.round(d.battery * 10) / 10, status: d.status, target: d.target,
        queue: d.type === "scanner" ? this.queues.get(d.id).length : d.deliveries.length,
        route: d.waypoints.map((w) => [round6(w[0]), round6(w[1])]),
      }));
      const zones = this.zones.map((z) => {
        const item = { id: z.id, lat: z.lat, lng: z.lng, status: z.status };
        if (z.aided) item.aided = true;
        return item;
      });
      return {
        tick: this.tick, comms: this.comms, weather: this.weather,
        blackout_left: this.comms === "blackout" ? Math.max(0, this.blackoutUntil - this.tick) : 0,
        cycle: this.cycle, complete: this.complete,
        meta: { scenario: this.data.name, cell: this.cell, zone_count: this.zones.length,
                base: { lat: this.base[0], lng: this.base[1] } },
        drones, zones,
        pending: this.coord.pending.map((p) => ({ ...p })),
        waiting: this.coord.waiting.concat(this.backlog),
        log: this.log.slice(-LOG_SENT).reverse(),
      };
    },
  };
});
