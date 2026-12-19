"""Drones and the Coordinator (the part of the system that proposes, never decides)."""
from planning import get_distance


class Drone:
    def __init__(self, drone_id, kind, base):
        self.id = drone_id
        self.type = kind              # "scanner" or "supplier"
        self.lat, self.lng = base
        self.battery = 100.0
        self.status = "idle"          # idle | deploying | scanning | delivering | returning | charging
        self.target = None            # zone id being scanned / delivered to
        self.waypoints = []           # remaining route, [(lat, lng), ...]
        self.dwell = 0                # ticks left hovering over the target
        self.deliveries = []          # suppliers: approved zones still to visit

    def move(self, speed):
        """Fly one tick along the route. Returns True once the last waypoint is reached."""
        if not self.waypoints:
            return True
        tlat, tlng = self.waypoints[0]
        dist = get_distance((self.lat, self.lng), (tlat, tlng))
        if dist <= speed:
            self.lat, self.lng = tlat, tlng
            self.waypoints.pop(0)
            return not self.waypoints
        self.lat += (tlat - self.lat) / dist * speed
        self.lng += (tlng - self.lng) / dist * speed
        return False


class Coordinator:
    def __init__(self):
        self.pending = []   # proposals waiting for the commander
        self.waiting = []   # zones that need a proposal but had no supplier available
        self._counter = 0

    def propose(self, drone_id, action, target_zone, reason):
        self._counter += 1
        proposal = {"id": f"P{self._counter}", "drone_id": drone_id, "action": action,
                    "target_zone": target_zone, "reason": reason}
        self.pending.append(proposal)
        return proposal

    def get(self, proposal_id):
        for p in self.pending:
            if p["id"] == proposal_id:
                return p
        return None

    def remove(self, proposal_id):
        self.pending = [p for p in self.pending if p["id"] != proposal_id]

    def pick_supplier(self, drones, position, low_battery):
        """Nearest supplier that is free; if none is free, the nearest one that is still
        usable (it queues the delivery). None if no supplier can take it at all."""
        usable = [d for d in drones if d.type == "supplier"
                  and d.status in ("idle", "delivering") and d.battery > low_battery]
        reserved = {p["drone_id"] for p in self.pending}
        free = [d for d in usable if d.status == "idle" and not d.deliveries and d.id not in reserved]
        pool = free or usable
        if not pool:
            return None
        best = pool[0]
        best_dist = get_distance((best.lat, best.lng), position)
        for d in pool[1:]:
            dist = get_distance((d.lat, d.lng), position)
            if dist < best_dist:
                best, best_dist = d, dist
        return best
