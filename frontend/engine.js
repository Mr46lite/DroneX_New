/*
 * DroneX simulation engine (standalone mode) entrypoint.
 * Combines the engine-*.js modules to mirror backend/simulation.py.
 * Works in the browser (window.DroneXEngine) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(
      require("./engine-geom.js"),
      require("./engine-astar.js"),
      require("./engine-agents.js"),
      require("./engine-scanners.js"),
      require("./engine-suppliers.js"),
      require("./engine-battery.js"),
      require("./engine-events.js"),
      require("./engine-commands.js")
    );
  } else {
    const p = root.DroneXParts;
    root.DroneXEngine = factory(
      p.geom, p.astar, p.agents, p.scanners, p.suppliers, p.battery, p.events, p.commands
    );
  }
})(typeof self !== "undefined" ? self : this, function (
  geom, astar, agents, scanners, suppliers, battery, events, commands
) {
  "use strict";

  const LOG_KEEP = 200;
  const { getDistance, pointInPolygon, assignStrips, boustrophedonOrder, buildZones } = geom;
  const { aStarRoute } = astar;
  const { Drone, Coordinator } = agents;

  class Engine {
    constructor(scenarioData) {
      this.data = scenarioData;
      this.reset();
    }

    reset() {
      const sc = this.data;
      this.p = sc.params;
      this.base = [sc.base.lat, sc.base.lng];
      this.cell = sc.cell;
      this.zones = buildZones(sc.polygon, sc.cell);
      this.zmap = new Map(this.zones.map((z) => [z.id, z]));
      this.tick = 0;
      this.comms = "normal";
      this.blackoutUntil = null;
      this.weather = "CLEAR";
      this.cycle = 1;
      this.complete = false;
      this.completeTick = null;
      this.rng = this.p.seed;
      this.log = [];
      this.survivorZones = sc.survivors.filter((z) => this.zmap.has(z));
      this.backlog = [];
      this.coord = new Coordinator();
      this._nextScanner = sc.fleet.scanners;
      this._nextSupplier = sc.fleet.suppliers;
      this.drones = [];
      for (let i = 0; i < sc.fleet.scanners; i++) this.drones.push(new Drone("S" + (i + 1), "scanner", this.base));
      for (let i = 0; i < sc.fleet.suppliers; i++) this.drones.push(new Drone("U" + (i + 1), "supplier", this.base));
      this.queues = new Map();
      for (const d of this.drones) if (d.type === "scanner") this.queues.set(d.id, []);
      this._buildQueues();
      this.say(`Mission start: ${this.zones.length} zones, ${sc.fleet.scanners} scanners, ${sc.fleet.suppliers} suppliers`);
    }

    say(msg) {
      this.log.push(`Tick ${this.tick}: ${msg}`);
      if (this.log.length > LOG_KEEP) this.log.splice(0, this.log.length - LOG_KEEP);
    }

    _drone(id) { return this.drones.find((d) => d.id === id) || null; }
    _scanners() { return this.drones.filter((d) => d.type === "scanner"); }
    _suppliers() { return this.drones.filter((d) => d.type === "supplier"); }
    _pos(zoneId) { const z = this.zmap.get(zoneId); return [z.lat, z.lng]; }
    _blockedIds() { return this.zones.filter((z) => z.status === "blocked").map((z) => z.id); }
    _route(start, target) {
      return aStarRoute(start, target, this._blockedIds(), this.zones, this.base, this.cell);
    }
    _nearest(drones, position) {
      let best = null, bestDist = 0.0;
      for (const d of drones) {
        const dist = getDistance([d.lat, d.lng], position);
        if (best === null || dist < bestDist) { best = d; bestDist = dist; }
      }
      return best;
    }
    _rand() {
      this.rng = (this.rng * 1664525 + 1013904223) % 4294967296;
      return this.rng / 4294967296;
    }
    _pickRandomSurvivors(count) {
      const pool = this.zones.filter((z) => z.status !== "blocked" && z.status !== "survivor_found").map((z) => z.id);
      const chosen = [];
      const n = Math.min(count, pool.length);
      for (let i = 0; i < n; i++) {
        const idx = Math.floor(this._rand() * pool.length);
        chosen.push(pool.splice(idx, 1)[0]);
      }
      return chosen;
    }
    _buildQueues() {
      const scanners = this._scanners();
      const unscanned = this.zones.filter((z) => z.status === "unscanned");
      for (const d of scanners) this.queues.set(d.id, []);
      if (unscanned.length === 0) return;
      const strips = assignStrips(unscanned, scanners.length);
      scanners.forEach((d, i) => this.queues.set(d.id, boustrophedonOrder(strips[i])));
    }

    update() {
      this.tick += 1;
      for (const ev of this.data.events) if (ev.tick === this.tick) this._runEvent(ev);
      if (this.comms === "blackout" && this.tick >= this.blackoutUntil) {
        this.comms = "normal";
        this.blackoutUntil = null;
        this.say("Comms restored, replaying queued commands");
        for (const p of this.coord.pending.filter((q) => q.queued)) this._execute(p);
      }
      this._maybeSpawn();
      this._flushWaiting();
      this._flushBacklog();
      for (const d of this.drones) {
        if (d.type === "scanner") this._stepScanner(d);
        else this._stepSupplier(d);
      }
      this._checkCycle();
    }
  }

  Object.assign(Engine.prototype, scanners, suppliers, battery, events, commands);

  return { Engine, buildZones, aStarRoute, pointInPolygon, assignStrips, boustrophedonOrder, getDistance };
});
