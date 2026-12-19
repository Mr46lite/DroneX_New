/* World events, obstacles, spawning, fleet management, and randomize mixin. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./engine-geom.js"), require("./engine-agents.js"));
  } else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.events = factory(root.DroneXParts.geom, root.DroneXParts.agents);
  }
})(typeof self !== "undefined" ? self : this, function (geom, agents) {
  "use strict";

  const { BASE, routeIsClear } = geom;
  const { Drone } = agents;
  const MIN_DRONES = 1, MAX_SCANNERS = 24, MAX_SUPPLIERS = 16;

  return {
    _runEvent(ev) {
      if (ev.type === "block") this._block(ev.zone);
      else if (ev.type === "battery") this._batteryEvent(ev.drone, ev.level);
      else if (ev.type === "blackout") this._startBlackout(ev.length !== undefined ? ev.length : this.p.blackout_length);
    },
    _maybeSpawn() {
      const p = this.p;
      if (this.tick < p.spawn_start || this.tick % p.spawn_every !== 0) return;
      if (this.survivorZones.length >= p.max_survivors) return;
      const free = this.zones
        .filter((z) => z.status !== "blocked" && z.status !== "survivor_found" && !this.survivorZones.includes(z.id))
        .map((z) => z.id);
      if (free.length) this.survivorZones.push(free[Math.floor(this._rand() * free.length)]);
    },
    _startBlackout(length) {
      const until = this.tick + length;
      this.blackoutUntil = this.comms === "normal" ? until : Math.max(this.blackoutUntil, until);
      this.comms = "blackout";
      this.say("COMMS BLACKOUT: drones fly on their own, commands will queue");
    },
    _batteryEvent(droneId, level) {
      const d = this._drone(droneId);
      if (d === null || d.status === "idle" || d.status === "charging") {
        this.say(`Scripted battery failure skipped, ${droneId} is at base`);
        return;
      }
      d.battery = level;
      this.say(`${droneId} battery failure, dropped to ${level}%`);
    },
    _block(zoneId) {
      const z = this.zmap.get(zoneId);
      if (!z || z.status === "blocked") return;
      z.status = "blocked";
      this.say(`${zoneId} is blocked by an obstacle`);
      const blockedPos = this._blockedIds().map((b) => this._pos(b));
      const clearance = this.cell * 0.48;
      for (const d of this.drones) {
        if (d.status === "idle" || d.status === "charging") continue;
        if (d.target === zoneId) this._abandonTarget(d, zoneId);
        else if (d.waypoints.length && !routeIsClear([d.lat, d.lng], d.waypoints, blockedPos, clearance)) {
          const goal = d.target && d.status !== "returning" ? d.target : BASE;
          const route = this._route([d.lat, d.lng], goal);
          if (route) { d.waypoints = route; this.say(`${d.id} rerouted around ${zoneId}`); }
        }
      }
    },

    _abandonTarget(d, zoneId) {
      d.target = null; d.dwell = 0;
      if (d.type === "scanner") {
        this.say(`${d.id} skips ${zoneId}, it is blocked`);
        this._nextOrHome(d);
      } else {
        this.say(`${d.id} cancels delivery to ${zoneId}, it is blocked`);
        d.status = "idle";
        this._startDelivery(d);
        if (d.status !== "delivering") this._sendHome(d);
      }
    },
    _clearBlocks() {
      const freed = this.zones.filter((z) => z.status === "blocked").map((z) => z.id);
      if (!freed.length) return;
      const scanners = this._scanners();
      for (const zoneId of freed) {
        this.zmap.get(zoneId).status = "unscanned";
        let shortest = scanners[0];
        for (const d of scanners.slice(1)) {
          if (this.queues.get(d.id).length < this.queues.get(shortest.id).length) shortest = d;
        }
        this.queues.get(shortest.id).push(zoneId);
      }
      this.complete = false; this.completeTick = null;
      this.say(`Obstacles cleared, ${freed.length} zones back in the sweep`);
    },

    _addDrone(droneType) {
      if (droneType === "scanner" && this._scanners().length < MAX_SCANNERS) {
        this._nextScanner += 1;
        const d = new Drone("S" + this._nextScanner, "scanner", this.base);
        this.drones.push(d); this.queues.set(d.id, []);
        this.say(`Added scanner ${d.id}`);
      } else if (droneType === "supplier" && this._suppliers().length < MAX_SUPPLIERS) {
        this._nextSupplier += 1;
        const d = new Drone("U" + this._nextSupplier, "supplier", this.base);
        this.drones.push(d);
        this.say(`Added supplier ${d.id}`);
      }
    },

    _removeDrone(droneType) {
      if (droneType !== "scanner" && droneType !== "supplier") return;
      const group = this.drones.filter((d) => d.type === droneType);
      if (group.length <= MIN_DRONES) return;
      const d = group[group.length - 1];
      this.drones.splice(this.drones.indexOf(d), 1);
      if (droneType === "scanner") {
        const q = this.queues.get(d.id) || [];
        this.queues.delete(d.id);
        const rem = (d.target ? [d.target] : []).concat(q).filter((z) => this.zmap.get(z).status === "unscanned");
        if (rem.length) {
          const scanners = this._scanners();
          let shortest = scanners[0];
          for (const o of scanners.slice(1)) {
            if (this.queues.get(o.id).length < this.queues.get(shortest.id).length) shortest = o;
          }
          this.queues.set(shortest.id, this.queues.get(shortest.id).concat(rem));
        }
        this.say(`Removed scanner ${d.id}`);
      } else {
        for (const zoneId of (d.target ? [d.target] : []).concat(d.deliveries)) this._dispatch(zoneId, null);
        const removedProps = this.coord.pending.filter((p) => p.drone_id === d.id);
        this.coord.pending = this.coord.pending.filter((p) => p.drone_id !== d.id);
        for (const p of removedProps) {
          if (p.queued) this.say(`Queued decision for ${p.id} cancelled, ${p.target_zone} needs re-approval`);
          if (!this.coord.waiting.includes(p.target_zone)) this.coord.waiting.push(p.target_zone);
        }
        this.say(`Removed supplier ${d.id}`);
      }
    },

    _randomizeSurvivors(cmd) {
      if (Object.prototype.hasOwnProperty.call(cmd, "seed") && cmd.seed !== null && cmd.seed !== undefined) {
        if (typeof cmd.seed !== "number" || !Number.isInteger(cmd.seed) || cmd.seed < 0) return;
        this.rng = cmd.seed % 4294967296;
      }
      this.survivorZones = this._pickRandomSurvivors(this.p.max_survivors);
      this.say(`Randomized ${this.survivorZones.length} survivor location(s)`);
    },
  };
});
