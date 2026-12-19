"""Scanner drone stepping, work stealing, and scan completion helpers."""


class ScannerMixin:
    def _step_scanner(self, d):
        if d.status == "charging":
            self._charge(d)
            return
        if d.status == "idle":
            if not self._take_work(d):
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
                self._finish_scan(d)
            return
        if d.move(self.p["speed"]):
            d.dwell = self.p["scan_dwell"]
            d.status = "scanning"

    def _take_work(self, d):
        if not self.queues[d.id]:
            self._rebalance_to(d)
        return self._assign_next(d, from_base=True)

    def _rebalance_to(self, d):
        """An idle scanner takes the back half of the longest queue."""
        donor = None
        for other in self._scanners():
            if other.id != d.id and len(self.queues[other.id]) >= 2:
                if donor is None or len(self.queues[other.id]) > len(self.queues[donor.id]):
                    donor = other
        if donor is None:
            return
        q = self.queues[donor.id]
        n = len(q) // 2
        self.queues[d.id] = q[-n:]
        self.queues[donor.id] = q[:-n]
        self.say(f"{d.id} takes {n} zones from {donor.id}")

    def _assign_next(self, d, from_base=False):
        """Point the scanner at its next reachable zone. False if it has nothing to do."""
        q = self.queues[d.id]
        while True:
            q[:] = [z for z in q if self.zmap[z]["status"] == "unscanned"]
            if not q:
                d.target, d.waypoints = None, []
                return False
            zone_id = q.pop(0)
            route = self._route((d.lat, d.lng), zone_id)
            if route:
                d.target, d.waypoints, d.dwell = zone_id, route, 0
                d.status = "deploying" if from_base else "scanning"
                return True
            self.say(f"{d.id} cannot reach {zone_id}, skipping it")

    def _next_or_home(self, d):
        if not self._assign_next(d):
            self._rebalance_to(d)
            if not self._assign_next(d):
                self._send_home(d)

    def _finish_scan(self, d):
        zone_id = d.target
        z = self.zmap[zone_id]
        if zone_id in self.survivor_zones:
            z["status"] = "survivor_found"
            self.say(f"{d.id} found a survivor in {zone_id}")
            self._request_aid(zone_id)
        else:
            z["status"] = "scanned"
        d.target = None
        self._next_or_home(d)
