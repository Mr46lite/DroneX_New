"""Geometry and routing helpers.

frontend/engine.js mirrors this file function for function. Distances use sqrt()
(not math.hypot) because JavaScript's Math.hypot rounds differently, and the two
engines must produce bit-identical routes.
"""
import heapq
import itertools
import math

BASE = "BASE"


def get_distance(p1, p2):
    dx, dy = p1[0] - p2[0], p1[1] - p2[1]
    return math.sqrt(dx * dx + dy * dy)


def point_in_polygon(point, poly):
    """Ray casting: is (lat, lng) inside the polygon [[lat, lng], ...]?"""
    lat, lng = point
    inside = False
    j = len(poly) - 1
    for i in range(len(poly)):
        lat_i, lng_i = poly[i]
        lat_j, lng_j = poly[j]
        if (lng_i > lng) != (lng_j > lng) and \
                lat < (lat_j - lat_i) * (lng - lng_i) / (lng_j - lng_i) + lat_i:
            inside = not inside
        j = i
    return inside


# ---------- sweep order ----------

def assign_strips(zones, n):
    """Split zones into n vertical strips (groups of whole columns, west to east)
    holding a roughly equal number of zones."""
    cols = sorted({z["col"] for z in zones})
    count = {c: sum(1 for z in zones if z["col"] == c) for c in cols}
    total = len(zones)
    strips = [[] for _ in range(n)]
    owner = {}
    cum = 0
    for c in cols:
        owner[c] = min(n - 1, int(((cum + count[c] / 2) * n) / total))
        cum += count[c]
    for z in zones:
        strips[owner[z["col"]]].append(z)
    return strips


def boustrophedon_order(zones):
    """Lawnmower order: rows south to north, alternating east/west."""
    rows = sorted({z["row"] for z in zones})
    order = []
    for r in rows:
        row = sorted((z for z in zones if z["row"] == r), key=lambda z: z["col"])
        if r % 2 == 1:
            row.reverse()
        order.extend(z["id"] for z in row)
    return order


# ---------- routing ----------

def _clear_of(a, b, point, clearance):
    """True if `point` is farther than `clearance` from the segment a-b."""
    abx, aby = b[0] - a[0], b[1] - a[1]
    denom = abx * abx + aby * aby
    t = 0.0 if denom == 0 else ((point[0] - a[0]) * abx + (point[1] - a[1]) * aby) / denom
    t = max(0.0, min(1.0, t))
    closest = (a[0] + t * abx, a[1] + t * aby)
    return get_distance(point, closest) > clearance


def segment_clear(a, b, blocked_positions, clearance):
    for p in blocked_positions:
        if get_distance(a, p) <= clearance:
            continue  # starting inside a no-go radius must not trap the drone
        if not _clear_of(a, b, p, clearance):
            return False
    return True


def route_is_clear(start, waypoints, blocked_positions, clearance):
    prev = tuple(start)
    for wp in waypoints:
        if not segment_clear(prev, tuple(wp), blocked_positions, clearance):
            return False
        prev = tuple(wp)
    return True


def a_star_route(start, target, blocked_ids, zones, base, cell):
    """A* over zone centres plus the base. `start` is a position (lat, lng) or a node id,
    `target` is a node id (a zone id or "BASE"). Returns waypoints or None."""
    neighbor_radius = cell * 1.45   # reaches diagonal neighbours (1.414 cells)
    start_radius = cell * 1.6
    clearance = cell * 0.48

    nodes = {z["id"]: (z["lat"], z["lng"]) for z in zones}
    nodes[BASE] = (base[0], base[1])
    blocked_pos = [nodes[b] for b in blocked_ids if b in nodes]

    start_pos = nodes[start] if isinstance(start, str) else (start[0], start[1])
    if target not in nodes or target in blocked_ids:
        return None
    start_id = start if isinstance(start, str) else "START"
    all_nodes = dict(nodes)
    if start_id == "START":
        all_nodes["START"] = start_pos

    def neighbours(node_id):
        pos = all_nodes[node_id]
        cands = [(get_distance(pos, p), n) for n, p in all_nodes.items()
                 if n != node_id and n not in blocked_ids]
        if node_id == "START":
            near = [(d, n) for d, n in cands
                    if d <= start_radius and segment_clear(pos, all_nodes[n], blocked_pos, clearance)]
            if near:
                return near
            if not cands:
                return []
            best = cands[0]
            for c in cands:
                if c[0] < best[0]:
                    best = c
            return [best]
        return [(d, n) for d, n in cands
                if d <= neighbor_radius and segment_clear(pos, all_nodes[n], blocked_pos, clearance)]

    counter = itertools.count()
    goal_pos = nodes[target]
    heap = [(get_distance(start_pos, goal_pos), next(counter), 0.0, start_id, [start_id])]
    best_g = {}
    while heap:
        _, _, g, cur, path = heapq.heappop(heap)
        if cur == target:
            wps = [all_nodes[n] for n in path[1:]]
            while len(wps) > 1 and get_distance(wps[0], start_pos) < 1e-9:
                wps.pop(0)
            return wps
        if g > best_g.get(cur, float("inf")):
            continue
        for d, n in neighbours(cur):
            ng = g + d
            if ng < best_g.get(n, float("inf")):
                best_g[n] = ng
                heapq.heappush(heap, (ng + get_distance(all_nodes[n], goal_pos),
                                      next(counter), ng, n, path + [n]))
    return None
