"""Battery drain, charging, low-battery recall, and return-to-base helpers."""
from planning import BASE


class BatteryMixin:
    def _drain(self, d):
        d.battery = max(0.0, d.battery - self.p["drain"] * self.scenario.weather[self.weather])

    def _charge(self, d):
        d.battery = min(100.0, d.battery + self.p["charge"])
        if d.battery >= 100.0:
            d.status = "idle"
            self.say(f"{d.id} fully charged")

    def _recall(self, d):
        """Low battery: hand the work to someone else, then fly home."""
        self.say(f"{d.id} low battery ({int(d.battery)}%), returning to base")
        if d.type == "scanner":
            remaining = ([d.target] if d.target else []) + self.queues[d.id]
            remaining = [z for z in remaining if self.zmap[z]["status"] == "unscanned"]
            self.queues[d.id] = []
            d.target, d.dwell = None, 0
            if remaining:
                others = [o for o in self._scanners() if o.id != d.id
                          and o.status in ("idle", "deploying", "scanning")]
                heir = self._nearest(others, (d.lat, d.lng))
                if heir is not None:
                    self.queues[heir.id].extend(remaining)
                    self.say(f"{heir.id} takes over {len(remaining)} zones from {d.id}")
                else:
                    self.queues[d.id] = remaining
                    self.say(f"No scanner free, {d.id} keeps {len(remaining)} zones for later")
        else:
            zones = ([d.target] if d.target else []) + d.deliveries
            d.deliveries, d.target, d.dwell = [], None, 0
            d.status = "returning"   # excludes itself from re-dispatch
            for zone_id in zones:
                self._dispatch(zone_id)
        self._send_home(d)

    def _send_home(self, d):
        d.target, d.dwell, d.status = None, 0, "returning"
        route = self._route((d.lat, d.lng), BASE)
        d.waypoints = route if route else [self.base]

    def _fly_home(self, d):
        if d.move(self.p["speed"] * self.p["return_factor"]):
            d.lat, d.lng = self.base
            d.waypoints = []
            if d.battery < 100.0:
                d.status = "charging"
                self.say(f"{d.id} landed, charging")
            else:
                d.status = "idle"
