"""Behaviour tests for the Python engine (planning, agents, simulation).

The scenario comes from frontend/scenario.json. Helpers below make small variants of it
(no scripted events, chosen survivors, a different fleet) so each test targets one rule.
"""
import copy
import json

from agents import Coordinator, Drone
from planning import (a_star_route, assign_strips, boustrophedon_order, get_distance,
                      point_in_polygon, route_is_clear)
from scenario import SCENARIO_PATH, Scenario, build_zones
from simulation import Simulation

REAL = json.loads(SCENARIO_PATH.read_text())


def make_sim(survivors=(), events=(), suppliers=None, **params):
    data = copy.deepcopy(REAL)
    data["survivors"] = list(survivors)
    data["events"] = list(events)
    data["params"].update(spawn_start=10 ** 9)           # no random survivors unless asked
    data["params"].update(params)
    if suppliers is not None:
        data["fleet"]["suppliers"] = suppliers
    return Simulation(Scenario(data=data))


def run(sim, ticks, approve=True, until=None):
    for _ in range(ticks):
        sim.update()
        if approve and sim.comms == "normal":
            for p in list(sim.coord.pending):
                sim.handle_command({"type": "approve", "id": p["id"]})
        if until and until(sim):
            return True
    return bool(until and until(sim))


def log_has(sim, text):
    return any(text in line for line in sim.log)


def aid_watcher(*zone_ids):
    """`until` predicate: true once every listed zone has been aided at some point.
    (The flag is cleared when the next sweep starts, so tests must watch, not look back.)"""
    seen = set()

    def watch(sim):
        seen.update(z["id"] for z in sim.zones if z.get("aided"))
        return set(zone_ids) <= seen
    return watch


# ---------------------------------------------------------------- scenario
def test_zones_are_cells_inside_the_polygon():
    sc = Scenario()
    zones = sc.new_zones()
    assert len(zones) == 68
    assert len({z["id"] for z in zones}) == 68
    assert all(point_in_polygon((z["lat"], z["lng"]), sc.polygon) for z in zones)
    assert all(z["status"] == "unscanned" for z in zones)
    assert point_in_polygon(sc.base, sc.polygon)


def test_polygon_test_rejects_outside_points():
    square = [[0, 0], [0, 1], [1, 1], [1, 0]]
    assert point_in_polygon((0.5, 0.5), square)
    assert not point_in_polygon((1.5, 0.5), square)


def test_build_zones_numbers_south_to_north_west_to_east():
    zones = build_zones([[0, 0], [0, 0.03], [0.02, 0.03], [0.02, 0]], 0.01)
    assert [z["id"] for z in zones] == ["Z1", "Z2", "Z3", "Z4", "Z5", "Z6"]
    assert zones[0]["lat"] < zones[3]["lat"] and zones[0]["lng"] < zones[1]["lng"]


# ------------------------------------------------------------ sweep order
def test_every_zone_is_in_exactly_one_queue():
    sim = make_sim()
    queued = [z for q in sim.queues.values() for z in q]
    assert sorted(queued) == sorted(z["id"] for z in sim.zones)


def test_strips_are_whole_columns_and_roughly_balanced():
    zones = Scenario().new_zones()
    strips = assign_strips(zones, 4)
    cols = [{z["col"] for z in s} for s in strips]
    for i in range(3):
        assert max(cols[i]) < min(cols[i + 1])           # strips do not interleave
    sizes = [len(s) for s in strips]
    assert max(sizes) - min(sizes) <= 8


def test_sweep_is_a_lawnmower_alternating_direction():
    strip = [z for z in Scenario().new_zones() if z["col"] in (0, 1, 2)]
    order = boustrophedon_order(strip)
    by_id = {z["id"]: z for z in strip}
    rows = {}
    for zid in order:
        rows.setdefault(by_id[zid]["row"], []).append(by_id[zid]["col"])
    for r, cols in rows.items():
        assert cols == sorted(cols, reverse=(r % 2 == 1))


# ----------------------------------------------------------------- routing
def test_route_avoids_blocked_zone():
    sim = make_sim()
    zones, base, cell = sim.zones, sim.base, sim.cell
    target = "Z4"
    direct = a_star_route(base, target, [], zones, base, cell)
    assert direct
    # block the zone nearest to the middle of the straight path, if it is not the target
    mid = ((base[0] + sim.zmap[target]["lat"]) / 2, (base[1] + sim.zmap[target]["lng"]) / 2)
    blocker = min((z for z in zones if z["id"] != target),
                  key=lambda z: get_distance((z["lat"], z["lng"]), mid))["id"]
    detour = a_star_route(base, target, [blocker], zones, base, cell)
    assert detour
    blocked_pos = [(sim.zmap[blocker]["lat"], sim.zmap[blocker]["lng"])]
    assert route_is_clear(base, detour, blocked_pos, cell * 0.48)


def test_blocked_target_has_no_route():
    sim = make_sim()
    assert a_star_route(sim.base, "Z4", ["Z4"], sim.zones, sim.base, sim.cell) is None


def test_fully_surrounded_zone_is_unreachable():
    sim = make_sim()
    z1 = sim.zmap["Z1"]
    ring = [z["id"] for z in sim.zones if z["id"] != "Z1" and
            get_distance((z["lat"], z["lng"]), (z1["lat"], z1["lng"])) <= sim.cell * 1.45]
    assert a_star_route(sim.base, "Z1", ring, sim.zones, sim.base, sim.cell) is None


def test_route_from_mid_air_position():
    sim = make_sim()
    route = a_star_route((13.0431, 80.2517), "Z30", [], sim.zones, sim.base, sim.cell)
    assert route and route[-1] == (sim.zmap["Z30"]["lat"], sim.zmap["Z30"]["lng"])


# ------------------------------------------------------------- coordinator
def test_nearest_free_supplier_is_chosen():
    drones = [Drone("U1", "supplier", (0.0, 0.0)), Drone("U2", "supplier", (0.0, 5.0))]
    assert Coordinator().pick_supplier(drones, (0.0, 4.0), 20).id == "U2"


def test_free_supplier_beats_a_closer_busy_one():
    busy, free = Drone("U1", "supplier", (0.0, 4.0)), Drone("U2", "supplier", (0.0, 0.0))
    busy.status = "delivering"
    assert Coordinator().pick_supplier([busy, free], (0.0, 4.0), 20).id == "U2"


def test_no_supplier_when_all_are_charging_or_low():
    a, b = Drone("U1", "supplier", (0, 0)), Drone("U2", "supplier", (0, 0))
    a.status = "charging"
    b.battery = 10
    assert Coordinator().pick_supplier([a, b], (0, 0), 20) is None


def test_proposal_ids_are_never_reused():
    c = Coordinator()
    ids = [c.propose("U1", "deliver", "Z1", "x")["id"], c.propose("U1", "deliver", "Z2", "y")["id"]]
    c.remove(ids[0])
    ids.append(c.propose("U1", "deliver", "Z3", "z")["id"])
    assert len(set(ids)) == 3


# ------------------------------------------------- the survivor-to-aid chain
def test_survivor_is_found_proposed_approved_and_aided():
    sim = make_sim(survivors=["Z57"])
    assert run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    p = sim.coord.pending[0]
    assert p["target_zone"] == "Z57" and sim.zmap["Z57"]["status"] == "survivor_found"
    assert sim.zmap["Z57"].get("aided") is None            # nothing is delivered before approval
    sim.handle_command({"type": "approve", "id": p["id"]})
    assert run(sim, 100, until=lambda s: s.zmap["Z57"].get("aided"))
    assert "Z57" not in sim.survivor_zones


def test_nothing_happens_without_the_commander():
    sim = make_sim(survivors=["Z57"])
    run(sim, 300, approve=False)
    assert sim.coord.pending and not sim.zmap["Z57"].get("aided")
    assert all(d.status in ("idle", "charging") for d in sim.drones if d.type == "supplier")


def test_override_redirects_the_delivery():
    sim = make_sim(survivors=["Z57"])
    run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "override", "id": pid, "zone": "Z30"})
    assert log_has(sim, "overridden")
    assert run(sim, 100, until=lambda s: s.zmap["Z30"].get("aided"))
    assert not sim.zmap["Z57"].get("aided")


def test_bad_commands_are_ignored_or_rejected():
    sim = make_sim(survivors=["Z57"])
    run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "override", "id": pid, "zone": "NOPE"})
    assert sim.coord.pending and log_has(sim, "Override rejected")
    for cmd in ({"type": "approve", "id": "P999"}, {"type": "nonsense"}, {},
                {"type": "weather", "value": "HAIL"}, {"type": "block", "zone": "NOPE"}):
        sim.handle_command(cmd)
    assert sim.weather == "CLEAR" and len(sim.coord.pending) == 1


def test_survivor_waits_when_no_supplier_is_available():
    """Old bug: with the only supplier busy or charging, a survivor was never served."""
    sim = make_sim(survivors=["Z57", "Z52"], suppliers=1)
    assert run(sim, 400, until=aid_watcher("Z57", "Z52"))


def test_supplier_low_battery_hands_delivery_to_someone_else():
    """Old bug: a recalled supplier dropped its delivery for good."""
    sim = make_sim(survivors=["Z57"])
    run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    sim.handle_command({"type": "approve", "id": sim.coord.pending[0]["id"]})
    run(sim, 3)
    flying = next(d for d in sim.drones if d.type == "supplier" and d.status == "delivering")
    flying.battery = 15
    assert run(sim, 120, until=lambda s: s.zmap["Z57"].get("aided"))
    assert log_has(sim, f"{flying.id} low battery")


# ---------------------------------------------------------------- blackout
def test_blackout_queues_commands_and_replays_them_when_comms_return():
    sim = make_sim(survivors=["Z57"])
    run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "blackout"})
    assert sim.comms == "blackout"
    sim.handle_command({"type": "approve", "id": pid})
    assert sim.coord.pending[0].get("queued") and log_has(sim, "queued until comms return")
    run(sim, sim.p["blackout_length"] - 2, approve=False)
    assert sim.comms == "blackout" and sim.coord.pending            # still waiting
    run(sim, 3, approve=False)
    assert sim.comms == "normal" and not sim.coord.pending          # replayed
    assert log_has(sim, "Comms restored")


def test_drones_keep_flying_during_a_blackout():
    sim = make_sim()
    sim.handle_command({"type": "blackout"})
    before = [(d.lat, d.lng) for d in sim.drones]
    run(sim, 5)
    assert [(d.lat, d.lng) for d in sim.drones] != before


# ------------------------------------------------------------------ blocks
def test_block_reroutes_a_drone_whose_path_crosses_it():
    sim = make_sim()
    run(sim, 7)
    s1 = sim.drones[0]
    path_zone = next(z["id"] for z in sim.zones
                     if (z["lat"], z["lng"]) in s1.waypoints and z["id"] != s1.target)
    sim.handle_command({"type": "block", "zone": path_zone})
    assert sim.zmap[path_zone]["status"] == "blocked"
    blocked_pos = [(sim.zmap[path_zone]["lat"], sim.zmap[path_zone]["lng"])]
    assert route_is_clear((s1.lat, s1.lng), s1.waypoints, blocked_pos, sim.cell * 0.48)


def test_scanner_skips_a_target_that_gets_blocked():
    sim = make_sim()
    run(sim, 3)
    s1 = sim.drones[0]
    target = s1.target
    sim.handle_command({"type": "block", "zone": target})
    assert s1.target != target and sim.zmap[target]["status"] == "blocked"


def test_blocked_zones_are_not_swept_and_clearing_puts_them_back():
    sim = make_sim()
    sim.handle_command({"type": "block", "zone": "Z40"})
    run(sim, 150, until=lambda s: s.complete)
    assert sim.zmap["Z40"]["status"] == "blocked"
    sim.handle_command({"type": "clear_blocks"})
    assert sim.zmap["Z40"]["status"] == "unscanned" and not sim.complete
    assert run(sim, 100, until=lambda s: s.zmap["Z40"]["status"] == "scanned")


# ------------------------------------------------------------ battery rules
def test_low_battery_scanner_hands_over_its_zones_and_returns():
    sim = make_sim()
    run(sim, 10)
    s1 = sim.drones[0]
    owned = set(sim.queues["S1"]) | {s1.target}
    s1.battery = 19
    sim.update()
    assert s1.status == "returning" and not sim.queues["S1"]
    held = {z for d in sim.drones[1:4] for z in sim.queues[d.id]} | {d.target for d in sim.drones[1:4]}
    assert {z for z in owned if sim.zmap[z]["status"] == "unscanned"} <= held
    run(sim, 60)
    assert s1.battery > 19                                   # it landed and charged


def test_charged_scanner_rejoins_the_sweep():
    sim = make_sim()
    run(sim, 10)
    sim.drones[0].battery = 19
    assert run(sim, 200, until=lambda s: log_has(s, "S1 fully charged"))
    assert run(sim, 20, until=lambda s: s.drones[0].status in ("deploying", "scanning"))


def test_storm_drains_faster_than_clear_weather():
    drained = {}
    for weather in ("CLEAR", "STORM"):
        sim = make_sim()
        sim.handle_command({"type": "weather", "value": weather})
        run(sim, 20)
        drained[weather] = 100 - sim.drones[0].battery
    assert drained["STORM"] > drained["CLEAR"] * 1.5


# ------------------------------------------------------------ keep running
def test_sweeps_repeat_and_zones_are_rescanned():
    sim = make_sim()
    assert run(sim, 250, until=lambda s: s.cycle >= 2)
    assert log_has(sim, "Sweep 1 complete") and log_has(sim, "Sweep 2 started")
    assert sum(1 for z in sim.zones if z["status"] == "unscanned") > 0


def test_new_survivors_appear_over_time_and_are_deterministic():
    def hidden(seed_ticks):
        sim = make_sim(spawn_start=10, spawn_every=5, max_survivors=4)
        for _ in range(seed_ticks):
            sim.update()
        return list(sim.survivor_zones)
    first = hidden(40)
    assert 1 <= len(first) <= 4
    assert first == hidden(40)


def test_survivor_spawning_stops_at_the_cap():
    sim = make_sim(spawn_start=1, spawn_every=1, max_survivors=2)
    run(sim, 30, approve=False)
    assert len(sim.survivor_zones) == 2


def test_long_run_never_leaves_a_drone_active_without_a_target():
    sim = make_sim(survivors=["Z57", "Z52"], spawn_start=20, spawn_every=10, max_survivors=4)
    sim.handle_command({"type": "weather", "value": "STORM"})
    for _ in range(600):
        sim.update()
        for p in list(sim.coord.pending):
            sim.handle_command({"type": "approve", "id": p["id"]})
        for d in sim.drones:
            assert 0 <= d.battery <= 100
            if d.status in ("deploying", "scanning", "delivering"):
                assert d.target is not None


# ----------------------------------------------------------- the demo itself
def test_default_scenario_plays_out_as_scripted():
    sim = Simulation()
    assert run(sim, 200, until=aid_watcher("Z57", "Z52"))
    assert run(sim, 100, until=lambda s: s.complete)          # then the sweep finishes
    text = "\n".join(sim.log)
    assert "Tick 8: Z7 is blocked" in text and "S1 rerouted around Z7" in text
    assert "Tick 33: S1 battery failure" in text and "takes over" in text
    assert "Tick 45: COMMS BLACKOUT" in text and "Tick 65: Comms restored" in text
    assert "Sweep 1 complete" in text


# ------------------------------------------------------------ state and reset
def test_state_matches_the_contract_and_is_json_serialisable():
    sim = Simulation()
    run(sim, 60)
    state = json.loads(json.dumps(sim.get_state()))
    assert set(state) == {"tick", "comms", "weather", "blackout_left", "cycle", "complete", "meta",
                          "drones", "zones", "pending", "waiting", "log"}
    assert set(state["meta"]) == {"scenario", "cell", "zone_count", "base"}
    assert len(state["drones"]) == 6 and len(state["zones"]) == state["meta"]["zone_count"]
    assert set(state["drones"][0]) == {"id", "type", "lat", "lng", "battery", "status",
                                       "target", "queue", "route"}
    assert {z["status"] for z in state["zones"]} <= {"unscanned", "scanned", "survivor_found", "blocked"}
    assert len(state["log"]) <= 40


def test_log_is_newest_first_and_bounded():
    sim = Simulation()
    run(sim, 400)
    assert len(sim.log) <= 200
    ticks = [int(line.split(":")[0].split()[1]) for line in sim.get_state()["log"]]
    assert ticks == sorted(ticks, reverse=True)


def test_reset_restores_the_initial_mission():
    sim = Simulation()
    fresh = json.dumps(Simulation().get_state(), sort_keys=True)
    run(sim, 100)
    sim.handle_command({"type": "weather", "value": "STORM"})
    sim.handle_command({"type": "reset"})
    assert json.dumps(sim.get_state(), sort_keys=True) == fresh


# ------------------------------------------------------- override re-queuing
def test_override_requeues_old_survivor_and_both_get_aided():
    sim = make_sim(survivors=["Z57"])
    assert run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "override", "id": pid, "zone": "Z30"})
    assert "Z57" in sim.coord.waiting
    assert run(sim, 150, until=aid_watcher("Z30", "Z57"))


def test_override_requeues_old_survivor_immediately_during_blackout():
    sim = make_sim(survivors=["Z57"])
    assert run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "blackout"})
    sim.handle_command({"type": "override", "id": pid, "zone": "Z30"})
    assert sim.comms == "blackout"
    assert "Z57" in sim.coord.waiting
    assert sim.coord.pending[0]["target_zone"] == "Z30"
    assert sim.coord.pending[0].get("queued") is True


def test_override_removes_new_zone_from_waiting_and_backlog():
    sim = make_sim(survivors=["Z57"])
    assert run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    sim.coord.waiting.append("Z30")
    sim.backlog.append("Z30")
    sim.handle_command({"type": "override", "id": pid, "zone": "Z30"})
    assert "Z30" not in sim.coord.waiting
    assert "Z30" not in sim.backlog


def test_override_does_not_requeue_if_same_or_already_handled():
    sim = make_sim(survivors=["Z57"])
    assert run(sim, 200, approve=False, until=lambda s: s.coord.pending)
    pid = sim.coord.pending[0]["id"]
    # Overriding to the same zone should not add it to waiting
    sim.handle_command({"type": "override", "id": pid, "zone": "Z57"})
    assert "Z57" not in sim.coord.waiting

    # If another supplier already has Z57 assigned, overriding should not re-queue it
    sim2 = make_sim(survivors=["Z57"])
    assert run(sim2, 200, approve=False, until=lambda s: s.coord.pending)
    pid2 = sim2.coord.pending[0]["id"]
    u2 = next(d for d in sim2.drones if d.id == "U2")
    u2.deliveries.append("Z57")
    sim2.handle_command({"type": "override", "id": pid2, "zone": "Z30"})
    assert "Z57" not in sim2.coord.waiting


# ------------------------------------------------------------ dynamic fleet
def test_add_and_remove_drone_limits_order_and_unique_ids():
    sim = make_sim()
    # Add up to max (24 scanners, 16 suppliers); extras ignored
    for _ in range(30):
        sim.handle_command({"type": "add_drone", "drone_type": "scanner"})
        sim.handle_command({"type": "add_drone", "drone_type": "supplier"})
    assert len(sim._scanners()) == 24
    assert len(sim._suppliers()) == 16

    # Remove newest first down to min 1 each; extras ignored
    for _ in range(30):
        sim.handle_command({"type": "remove_drone", "drone_type": "scanner"})
        sim.handle_command({"type": "remove_drone", "drone_type": "supplier"})
    assert [d.id for d in sim._scanners()] == ["S1"]
    assert [d.id for d in sim._suppliers()] == ["U1"]

    # Adding again never reuses IDs (24 were created -> next is S25; 16 -> U17)
    sim.handle_command({"type": "add_drone", "drone_type": "scanner"})
    sim.handle_command({"type": "add_drone", "drone_type": "supplier"})
    assert sim._scanners()[-1].id == "S25"
    assert sim._suppliers()[-1].id == "U17"


def test_added_scanner_gets_work_via_rebalancing():
    sim = make_sim()
    run(sim, 3)
    sim.handle_command({"type": "add_drone", "drone_type": "scanner"})
    s5 = sim._drone("S5")
    assert s5 is not None and s5.status == "idle"
    run(sim, 3)
    assert log_has(sim, "S5 takes")
    assert s5.status in ("deploying", "scanning")


def test_removed_scanner_hands_zones_to_shortest_queue():
    sim = make_sim()
    run(sim, 5)
    s4 = sim._drone("S4")
    expected = ([s4.target] if s4.target else []) + list(sim.queues["S4"])
    expected = [z for z in expected if sim.zmap[z]["status"] == "unscanned"]
    assert expected
    others = [d for d in sim._scanners() if d.id != "S4"]
    shortest = min(others, key=lambda d: len(sim.queues[d.id]))
    before = list(sim.queues[shortest.id])
    sim.handle_command({"type": "remove_drone", "drone_type": "scanner"})
    assert sim._drone("S4") is None
    assert "S4" not in sim.queues
    assert sim.queues[shortest.id] == before + expected


def test_removed_supplier_redispatches_and_moves_proposals_to_waiting():
    sim = make_sim(survivors=["Z57", "Z52"])
    u2 = sim._drone("U2")
    u2.status = "delivering"
    u2.target = "Z10"
    u2.deliveries = ["Z11"]
    p = sim.coord.propose("U2", "deliver", "Z57", "Survivor found in Z57")
    sim.handle_command({"type": "remove_drone", "drone_type": "supplier"})
    assert sim._drone("U2") is None
    u1 = sim._drone("U1")
    assert "Z10" in u1.deliveries and "Z11" in u1.deliveries
    assert sim.coord.get(p["id"]) is None
    assert "Z57" in sim.coord.waiting


# ---------------------------------------------- randomize & validation
def test_randomize_survivors_with_and_without_seed():
    sim1 = make_sim()
    sim2 = make_sim()
    big_seed = 1797155809123
    sim1.handle_command({"type": "randomize_survivors", "seed": big_seed})
    sim2.handle_command({"type": "randomize_survivors", "seed": big_seed})
    assert len(sim1.survivor_zones) == sim1.p["max_survivors"]
    assert len(set(sim1.survivor_zones)) == sim1.p["max_survivors"]
    assert all(sim1.zmap[z]["status"] not in ("blocked", "survivor_found") for z in sim1.survivor_zones)
    assert sim1.survivor_zones == sim2.survivor_zones

    # Can pick scanned zones, never blocked or survivor_found
    for z in sim1.zones:
        z["status"] = "scanned"
    sim1.zmap["Z1"]["status"] = "blocked"
    sim1.zmap["Z2"]["status"] = "survivor_found"
    sim1.handle_command({"type": "randomize_survivors"})
    assert len(sim1.survivor_zones) == sim1.p["max_survivors"]
    assert "Z1" not in sim1.survivor_zones and "Z2" not in sim1.survivor_zones


def test_invalid_drone_type_and_seed_are_ignored():
    sim = make_sim()
    before_drones = [d.id for d in sim.drones]
    before_survivors = list(sim.survivor_zones)
    before_rng = sim.rng
    for bad in (
        {"type": "add_drone", "drone_type": "invalid"},
        {"type": "add_drone", "drone_type": None},
        {"type": "add_drone"},
        {"type": "remove_drone", "drone_type": "invalid"},
        {"type": "remove_drone", "drone_type": 123},
        {"type": "randomize_survivors", "seed": "abc"},
        {"type": "randomize_survivors", "seed": -1},
        {"type": "randomize_survivors", "seed": 1.5},
        {"type": "randomize_survivors", "seed": True},
        {"type": "randomize_survivors", "seed": []},
    ):
        sim.handle_command(bad)
    assert [d.id for d in sim.drones] == before_drones
    assert sim.survivor_zones == before_survivors
    assert sim.rng == before_rng


def test_reset_restores_default_fleet_scripted_survivors_and_seed():
    sim = Simulation()
    sim.handle_command({"type": "add_drone", "drone_type": "scanner"})
    sim.handle_command({"type": "add_drone", "drone_type": "supplier"})
    sim.handle_command({"type": "randomize_survivors", "seed": 42})
    sim.handle_command({"type": "reset"})
    assert [d.id for d in sim._scanners()] == ["S1", "S2", "S3", "S4"]
    assert [d.id for d in sim._suppliers()] == ["U1", "U2"]
    assert sim.survivor_zones == ["Z57", "Z52"]
    assert sim.rng == sim.p["seed"]
