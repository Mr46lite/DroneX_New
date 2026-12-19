"""Sweep cycles, commander command handling, and JSON state serialization."""

LOG_SENT = 40    # lines sent to clients, newest first


class CommandsMixin:
    def _check_cycle(self):
        if not self.complete:
            pending = set()
            for q in self.queues.values():
                pending.update(q)
            for d in self._scanners():
                if d.target:
                    pending.add(d.target)
            if any(z["status"] == "unscanned" and z["id"] in pending for z in self.zones):
                return
            skipped = sum(1 for z in self.zones if z["status"] == "unscanned")
            blocked = len(self._blocked_ids())
            self.complete, self.complete_tick = True, self.tick
            self.say(f"Sweep {self.cycle} complete ({blocked} blocked, {skipped} unreachable), "
                     f"next sweep in {self.p['sweep_pause']}s")
        elif self.tick - self.complete_tick >= self.p["sweep_pause"]:
            self._new_cycle()

    def _new_cycle(self):
        self.cycle += 1
        self.complete, self.complete_tick = False, None
        for z in self.zones:
            if z["status"] == "scanned" or (z["status"] == "survivor_found" and z.get("aided")):
                z["status"] = "unscanned"
                z.pop("aided", None)
        self._build_queues()
        self.say(f"Sweep {self.cycle} started")

    def _apply_override(self, p, zone):
        if not isinstance(zone, str) or zone not in self.zmap:
            self.say(f"Override rejected, unknown zone {zone}")
            return False
        if self.zmap[zone]["status"] == "blocked":
            self.say(f"Override rejected, {zone} is blocked")
            return False
        old_zone = p["target_zone"]
        p["target_zone"], p["overridden"] = zone, True
        self.coord.waiting = [z for z in self.coord.waiting if z != zone]
        self.backlog = [z for z in self.backlog if z != zone]
        if old_zone != zone:
            oz = self.zmap.get(old_zone)
            if oz is not None and oz["status"] == "survivor_found" and not oz.get("aided"):
                assigned = any(
                    d.type == "supplier" and (d.target == old_zone or old_zone in d.deliveries)
                    for d in self.drones)
                pending = any(q["target_zone"] == old_zone for q in self.coord.pending)
                queued = (old_zone in self.coord.waiting) or (old_zone in self.backlog)
                if not assigned and not pending and not queued:
                    self.coord.waiting.append(old_zone)
        return True

    def handle_command(self, cmd):
        kind = cmd.get("type")
        if kind in ("approve", "override"):
            p = self.coord.get(cmd.get("id"))
            if p is None:
                return
            if kind == "override" and not self._apply_override(p, cmd.get("zone")):
                return
            if self.comms == "blackout":
                p["queued"] = True
                self.say(f"BLACKOUT: {kind} of {p['id']} queued until comms return")
                return
            self._execute(p)
        elif kind == "block":
            self._block(cmd.get("zone"))
        elif kind == "clear_blocks":
            self._clear_blocks()
        elif kind == "weather":
            value = cmd.get("value")
            if value in self.scenario.weather:
                self.weather = value
                self.say(f"Weather set to {value}, battery drain x{self.scenario.weather[value]:.1f}")
        elif kind == "blackout":
            self._start_blackout(self.p["blackout_length"])
        elif kind == "add_drone":
            self._add_drone(cmd.get("drone_type"))
        elif kind == "remove_drone":
            self._remove_drone(cmd.get("drone_type"))
        elif kind == "randomize_survivors":
            self._randomize_survivors(cmd)
        elif kind == "reset":
            self.reset()

    def get_state(self):
        def r(x):
            return round(x, 6)
        drones = [{
            "id": d.id, "type": d.type, "lat": r(d.lat), "lng": r(d.lng),
            "battery": round(d.battery, 1), "status": d.status, "target": d.target,
            "queue": len(self.queues[d.id]) if d.type == "scanner" else len(d.deliveries),
            "route": [[r(a), r(b)] for a, b in d.waypoints],
        } for d in self.drones]
        zones = []
        for z in self.zones:
            item = {"id": z["id"], "lat": z["lat"], "lng": z["lng"], "status": z["status"]}
            if z.get("aided"):
                item["aided"] = True
            zones.append(item)
        return {
            "tick": self.tick, "comms": self.comms, "weather": self.weather,
            "blackout_left": max(0, self.blackout_until - self.tick) if self.comms == "blackout" else 0,
            "cycle": self.cycle, "complete": self.complete,
            "meta": {"scenario": self.scenario.name, "cell": self.cell,
                     "zone_count": len(self.zones), "base": {"lat": self.base[0], "lng": self.base[1]}},
            "drones": drones, "zones": zones,
            "pending": [dict(p) for p in self.coord.pending],
            "waiting": list(self.coord.waiting) + list(self.backlog),
            "log": list(reversed(self.log[-LOG_SENT:])),
        }
