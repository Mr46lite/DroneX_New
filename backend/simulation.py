"""The world: ticks, scripted events, drone behaviour and commander commands.

One tick = one second. frontend/engine.js (and its engine-*.js modules) mirror this
engine; backend/test_parity.py checks that both engines produce the same state.
"""
from agents import Coordinator, Drone
from planning import a_star_route, assign_strips, boustrophedon_order, get_distance
from scenario import Scenario
from sim_battery import BatteryMixin
from sim_commands import CommandsMixin
from sim_events import EventsMixin
from sim_scanners import ScannerMixin
from sim_suppliers import SupplierMixin

LOG_KEEP = 200   # lines kept in memory


class Simulation(ScannerMixin, SupplierMixin, BatteryMixin, EventsMixin, CommandsMixin):
    def __init__(self, scenario=None):
        self.scenario = scenario or Scenario()
        self.reset()

    def reset(self):
        sc = self.scenario
        self.p = sc.params
        self.base = sc.base
        self.cell = sc.cell
        self.zones = sc.new_zones()
        self.zmap = {z["id"]: z for z in self.zones}
        self.tick = 0
        self.comms = "normal"
        self.blackout_until = None
        self.weather = "CLEAR"
        self.cycle = 1
        self.complete = False
        self.complete_tick = None
        self.rng = self.p["seed"]
        self.log = []
        self.survivor_zones = [z for z in sc.survivors if z in self.zmap]
        self.backlog = []
        self.coord = Coordinator()
        self._next_scanner = sc.n_scanners
        self._next_supplier = sc.n_suppliers
        self.drones = [Drone(f"S{i + 1}", "scanner", self.base) for i in range(sc.n_scanners)]
        self.drones += [Drone(f"U{i + 1}", "supplier", self.base) for i in range(sc.n_suppliers)]
        self.queues = {d.id: [] for d in self.drones if d.type == "scanner"}
        self._build_queues()
        self.say(f"Mission start: {len(self.zones)} zones, {sc.n_scanners} scanners, "
                 f"{sc.n_suppliers} suppliers")

    def say(self, msg):
        self.log.append(f"Tick {self.tick}: {msg}")
        if len(self.log) > LOG_KEEP:
            del self.log[:-LOG_KEEP]

    def _drone(self, drone_id):
        for d in self.drones:
            if d.id == drone_id:
                return d
        return None

    def _scanners(self):
        return [d for d in self.drones if d.type == "scanner"]

    def _suppliers(self):
        return [d for d in self.drones if d.type == "supplier"]

    def _pos(self, zone_id):
        z = self.zmap[zone_id]
        return (z["lat"], z["lng"])

    def _blocked_ids(self):
        return [z["id"] for z in self.zones if z["status"] == "blocked"]

    def _route(self, start, target):
        return a_star_route(start, target, self._blocked_ids(), self.zones, self.base, self.cell)

    def _nearest(self, drones, position):
        best, best_dist = None, 0.0
        for d in drones:
            dist = get_distance((d.lat, d.lng), position)
            if best is None or dist < best_dist:
                best, best_dist = d, dist
        return best

    def _rand(self):
        """Tiny deterministic generator so both engines draw identical numbers."""
        self.rng = (self.rng * 1664525 + 1013904223) % 4294967296
        return self.rng / 4294967296

    def _pick_random_survivors(self, count):
        pool = [z["id"] for z in self.zones if z["status"] not in ("blocked", "survivor_found")]
        chosen = []
        for _ in range(min(count, len(pool))):
            idx = int(self._rand() * len(pool))
            chosen.append(pool.pop(idx))
        return chosen

    def _build_queues(self):
        """Give every scanner a vertical strip, swept in lawnmower order."""
        scanners = self._scanners()
        unscanned = [z for z in self.zones if z["status"] == "unscanned"]
        for d in scanners:
            self.queues[d.id] = []
        if not unscanned:
            return
        for d, strip in zip(scanners, assign_strips(unscanned, len(scanners))):
            self.queues[d.id] = boustrophedon_order(strip)

    def update(self):
        self.tick += 1
        for ev in self.scenario.events:
            if ev["tick"] == self.tick:
                self._run_event(ev)
        if self.comms == "blackout" and self.tick >= self.blackout_until:
            self.comms, self.blackout_until = "normal", None
            self.say("Comms restored, replaying queued commands")
            for p in [p for p in self.coord.pending if p.get("queued")]:
                self._execute(p)
        self._maybe_spawn()
        self._flush_waiting()
        self._flush_backlog()
        for d in self.drones:
            if d.type == "scanner":
                self._step_scanner(d)
            else:
                self._step_supplier(d)
        self._check_cycle()
