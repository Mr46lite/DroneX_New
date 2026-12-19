"""Loads frontend/scenario.json (the single source of truth shared by the Python
backend and the browser engine) and turns the polygon into a grid of zones."""
import json
import math
from pathlib import Path

from planning import point_in_polygon

SCENARIO_PATH = Path(__file__).resolve().parent.parent / "frontend" / "scenario.json"


def build_zones(polygon, cell):
    """One zone per grid cell whose centre lies inside the polygon.
    Ids are Z1, Z2, ... numbered south to north, west to east."""
    lats = [p[0] for p in polygon]
    lngs = [p[1] for p in polygon]
    min_lat, min_lng = min(lats), min(lngs)
    rows = math.ceil((max(lats) - min_lat) / cell - 1e-9)
    cols = math.ceil((max(lngs) - min_lng) / cell - 1e-9)
    zones = []
    for r in range(rows):
        for c in range(cols):
            lat = min_lat + cell * (r + 0.5)
            lng = min_lng + cell * (c + 0.5)
            if point_in_polygon((lat, lng), polygon):
                zones.append({
                    "id": f"Z{len(zones) + 1}",
                    "lat": round(lat, 6), "lng": round(lng, 6),
                    "status": "unscanned", "row": r, "col": c,
                })
    return zones


class Scenario:
    def __init__(self, path=None, data=None):
        if data is None:
            data = json.loads(Path(path or SCENARIO_PATH).read_text())
        self.data = data
        self.name = data["name"]
        self.base = (data["base"]["lat"], data["base"]["lng"])
        self.polygon = data["polygon"]
        self.cell = data["cell"]
        self.n_scanners = data["fleet"]["scanners"]
        self.n_suppliers = data["fleet"]["suppliers"]
        self.params = data["params"]
        self.weather = data["weather"]
        self.survivors = list(data["survivors"])
        self.events = list(data["events"])

    def new_zones(self):
        return build_zones(self.polygon, self.cell)
