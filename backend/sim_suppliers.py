"""Supplier drone stepping, deliveries, and coordinator aid dispatch."""


class SupplierMixin:
    def _step_supplier(self, d):
        if d.status == "charging":
            self._charge(d)
            return
        if d.status == "idle":
            if not d.deliveries:
                return
            self._start_delivery(d)
            if d.status != "delivering":
                return
        self._drain(d)
        if d.status != "returning" and d.battery <= self.p["low_battery"]:
            self._recall(d)
        if d.status == "returning":
            self._fly_home(d)
            return
        if d.dwell > 0:
            d.dwell -= 1
            if d.dwell == 0:
                self._deliver(d)
            return
        if d.move(self.p["speed"] * self.p["supplier_factor"]):
            d.dwell = self.p["deliver_dwell"]

    def _start_delivery(self, d):
        while d.deliveries:
            zone_id = d.deliveries.pop(0)
            z = self.zmap.get(zone_id)
            if z is None or z.get("aided"):
                continue
            route = self._route((d.lat, d.lng), zone_id)
            if route:
                d.target, d.waypoints, d.dwell, d.status = zone_id, route, 0, "delivering"
                return
            self.say(f"{d.id} cannot reach {zone_id}, delivery dropped")

    def _deliver(self, d):
        zone_id = d.target
        self.zmap[zone_id]["aided"] = True
        if zone_id in self.survivor_zones:
            self.survivor_zones.remove(zone_id)
        self.say(f"{d.id} delivered aid to {zone_id}")
        d.target = None
        d.status = "idle"
        self._start_delivery(d)
        if d.status != "delivering":
            self._send_home(d)

    def _request_aid(self, zone_id):
        sup = self.coord.pick_supplier(self.drones, self._pos(zone_id), self.p["low_battery"])
        if sup is None:
            self.coord.waiting.append(zone_id)
            self.say(f"No supplier available for {zone_id}, will propose when one is ready")
            return
        p = self.coord.propose(sup.id, "deliver", zone_id, f"Survivor found in {zone_id}")
        self.say(f"Coordinator proposes {p['id']}: {sup.id} delivers aid to {zone_id}")

    def _flush_waiting(self):
        for zone_id in list(self.coord.waiting):
            sup = self.coord.pick_supplier(self.drones, self._pos(zone_id), self.p["low_battery"])
            if sup is not None:
                self.coord.waiting.remove(zone_id)
                p = self.coord.propose(sup.id, "deliver", zone_id, f"Survivor found in {zone_id}")
                self.say(f"Coordinator proposes {p['id']}: {sup.id} delivers aid to {zone_id}")

    def _flush_backlog(self):
        for zone_id in list(self.backlog):
            sup = self.coord.pick_supplier(self.drones, self._pos(zone_id), self.p["low_battery"])
            if sup is not None:
                self.backlog.remove(zone_id)
                sup.deliveries.append(zone_id)

    def _delivery_assigned(self, zone_id):
        if zone_id in self.backlog:
            return True
        return any(d.type == "supplier" and (d.target == zone_id or zone_id in d.deliveries)
                   for d in self.drones)

    def _dispatch(self, zone_id, preferred=None):
        """Hand an approved delivery to a supplier (the proposed one if still usable)."""
        if self._delivery_assigned(zone_id):
            self.say(f"{zone_id} already has a delivery assigned, skipping duplicate")
            return
        low = self.p["low_battery"]
        d = self._drone(preferred) if preferred else None
        if d is None or d.type != "supplier" or d.status not in ("idle", "delivering") \
                or d.battery <= low:
            d = self.coord.pick_supplier(self.drones, self._pos(zone_id), low)
        if d is None:
            self.backlog.append(zone_id)
            self.say(f"No supplier free, delivery to {zone_id} is queued")
        else:
            d.deliveries.append(zone_id)

    def _execute(self, p):
        self.coord.remove(p["id"])
        verb = "overridden" if p.get("overridden") else "approved"
        self.say(f"Commander {verb} {p['id']}: {p['drone_id']} -> {p['target_zone']}")
        self._dispatch(p["target_zone"], p["drone_id"])
