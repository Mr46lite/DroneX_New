"""Extra regression tests for override validation, dedupe, blackout removal, and log parity."""
import copy
import json

from scenario import SCENARIO_PATH, Scenario
from simulation import Simulation

REAL = json.loads(SCENARIO_PATH.read_text())


def make_sim(survivors=(), events=(), **params):
    data = copy.deepcopy(REAL)
    data["survivors"] = list(survivors)
    data["events"] = list(events)
    data["params"].update(spawn_start=10 ** 9)
    data["params"].update(params)
    return Simulation(Scenario(data=data))


def run_until(sim, ticks, pred):
    for _ in range(ticks):
        sim.update()
        if pred(sim):
            return True
    return False


def test_override_rejects_blocked_zone_without_losing_proposal():
    sim = make_sim(survivors=["Z57"])
    assert run_until(sim, 200, lambda s: bool(s.coord.pending))
    pid = sim.coord.pending[0]["id"]
    sim.handle_command({"type": "block", "zone": "Z30"})
    sim.handle_command({"type": "override", "id": pid, "zone": "Z30"})
    prop = sim.coord.get(pid)
    assert prop is not None and prop["target_zone"] == "Z57"
    assert not prop.get("overridden")
    assert any("Override rejected, Z30 is blocked" in line for line in sim.log)


def test_dispatch_skips_duplicate_active_delivery():
    sim = make_sim(survivors=["Z57"])
    u1, u2 = sim._drone("U1"), sim._drone("U2")
    u1.deliveries.append("Z30")
    sim._dispatch("Z30", preferred="U2")
    assert "Z30" not in u2.deliveries
    assert any("already has a delivery assigned" in line for line in sim.log)


def test_removing_supplier_with_queued_blackout_decision_logs_notice():
    sim = make_sim(survivors=["Z57"])
    p = sim.coord.propose("U2", "deliver", "Z57", "Survivor found in Z57")
    sim.handle_command({"type": "blackout"})
    sim.handle_command({"type": "approve", "id": p["id"]})
    sim.handle_command({"type": "remove_drone", "drone_type": "supplier"})
    assert sim.coord.get(p["id"]) is None
    assert "Z57" in sim.coord.waiting
    assert any(f"Queued decision for {p['id']} cancelled" in line for line in sim.log)


def test_weather_log_uses_one_decimal_precision():
    data = copy.deepcopy(REAL)
    data["weather"]["STORM"] = 1.75
    sim = Simulation(Scenario(data=data))
    sim.handle_command({"type": "weather", "value": "STORM"})
    assert any("battery drain x1.8" in line for line in sim.log)
