"""World events, obstacles, spawning, fleet management, and survivor randomization."""
from agents import Drone
from planning import BASE, route_is_clear

MIN_DRONES = 1
MAX_SCANNERS = 24
MAX_SUPPLIERS = 16


class EventsMixin:
    def _run_event(self, ev):
        if ev["type"] == "block":
            self._block(ev["zone"])
        elif ev["type"] == "battery":
            self._battery_event(ev["drone"], ev["level"])
        elif ev["type"] == "blackout":
            self._start_blackout(ev.get("length", self.p["blackout_length"]))

    def _maybe_spawn(self):
        """New survivors appear over time so the mission never runs out of work."""
        p = self.p
        if self.tick < p["spawn_start"] or self.tick % p["spawn_every"] != 0:
            return
        if len(self.survivor_zones) >= p["max_survivors"]:
            return
        free = [z["id"] for z in self.zones
                if z["status"] not in ("blocked", "survivor_found")
                and z["id"] not in self.survivor_zones]
        if free:
            self.survivor_zones.append(free[int(self._rand() * len(free))])

    def _start_blackout(self, length):
        until = self.tick + length
        self.blackout_until = until if self.comms == "normal" else max(self.blackout_until, until)
        self.comms = "blackout"
        self.say("COMMS BLACKOUT: drones fly on their own, commands will queue")

    def _battery_event(self, drone_id, level):
        d = self._drone(drone_id)
        if d is None or d.status in ("idle", "charging"):
            self.say(f"Scripted battery failure skipped, {drone_id} is at base")
            return
        d.battery = level
        self.say(f"{drone_id} battery failure, dropped to {level}%")

    def _block(self, zone_id):
        z = self.zmap.get(zone_id)
        if z is None or z["status"] == "blocked":
            return
        z["status"] = "blocked"
        self.say(f"{zone_id} is blocked by an obstacle")
        blocked_pos = [self._pos(b) for b in self._blocked_ids()]
        clearance = self.cell * 0.48
        for d in self.drones:
            if d.status in ("idle", "charging"):
                continue
            if d.target == zone_id:
                self._abandon_target(d, zone_id)
            elif d.waypoints and not route_is_clear((d.lat, d.lng), d.waypoints, blocked_pos, clearance):
                goal = d.target if d.target and d.status != "returning" else BASE
                route = self._route((d.lat, d.lng), goal)
                if route:
                    d.waypoints = route
                    self.say(f"{d.id} rerouted around {zone_id}")

    def _abandon_target(self, d, zone_id):
        d.target, d.dwell = None, 0
        if d.type == "scanner":
            self.say(f"{d.id} skips {zone_id}, it is blocked")
            self._next_or_home(d)
        else:
            self.say(f"{d.id} cancels delivery to {zone_id}, it is blocked")
            d.status = "idle"
            self._start_delivery(d)
            if d.status != "delivering":
                self._send_home(d)

    def _clear_blocks(self):
        freed = [z["id"] for z in self.zones if z["status"] == "blocked"]
        if not freed:
            return
        scanners = self._scanners()
        for zone_id in freed:
            self.zmap[zone_id]["status"] = "unscanned"
            shortest = min(scanners, key=lambda d: len(self.queues[d.id]))
            self.queues[shortest.id].append(zone_id)
        self.complete, self.complete_tick = False, None
        self.say(f"Obstacles cleared, {len(freed)} zones back in the sweep")

    def _add_drone(self, drone_type):
        if drone_type == "scanner" and len(self._scanners()) < MAX_SCANNERS:
            self._next_scanner += 1
            d = Drone(f"S{self._next_scanner}", "scanner", self.base)
            self.drones.append(d)
            self.queues[d.id] = []
            self.say(f"Added scanner {d.id}")
        elif drone_type == "supplier" and len(self._suppliers()) < MAX_SUPPLIERS:
            self._next_supplier += 1
            d = Drone(f"U{self._next_supplier}", "supplier", self.base)
            self.drones.append(d)
            self.say(f"Added supplier {d.id}")

    def _remove_drone(self, drone_type):
        if drone_type not in ("scanner", "supplier"):
            return
        group = [d for d in self.drones if d.type == drone_type]
        if len(group) <= MIN_DRONES:
            return
        d = group[-1]
        self.drones.remove(d)
        if drone_type == "scanner":
            remaining = ([d.target] if d.target else []) + self.queues.pop(d.id, [])
            remaining = [z for z in remaining if self.zmap[z]["status"] == "unscanned"]
            if remaining:
                shortest = min(self._scanners(), key=lambda o: len(self.queues[o.id]))
                self.queues[shortest.id].extend(remaining)
            self.say(f"Removed scanner {d.id}")
        else:
            for zone_id in ([d.target] if d.target else []) + list(d.deliveries):
                self._dispatch(zone_id)
            removed_props = [p for p in self.coord.pending if p["drone_id"] == d.id]
            self.coord.pending = [p for p in self.coord.pending if p["drone_id"] != d.id]
            for p in removed_props:
                if p.get("queued"):
                    self.say(f"Queued decision for {p['id']} cancelled, {p['target_zone']} needs re-approval")
                if p["target_zone"] not in self.coord.waiting:
                    self.coord.waiting.append(p["target_zone"])
            self.say(f"Removed supplier {d.id}")

    def _randomize_survivors(self, cmd):
        if "seed" in cmd and cmd["seed"] is not None:
            seed = cmd["seed"]
            if isinstance(seed, bool) or not isinstance(seed, int) or seed < 0:
                return
            self.rng = seed % 4294967296
        self.survivor_zones = self._pick_random_survivors(self.p["max_survivors"])
        self.say(f"Randomized {len(self.survivor_zones)} survivor location(s)")
