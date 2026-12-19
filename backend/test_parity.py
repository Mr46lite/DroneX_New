"""The Python backend and the browser engine (frontend/engine.js) must behave identically.

Both are run through the same scripted scenario (parity_script.json) and every sampled
state is compared: positions within 1e-5, everything else exactly, including the event log.
Skipped automatically if Node.js is not installed.
"""
import json
import shutil
import subprocess
from pathlib import Path

import pytest

from scenario import SCENARIO_PATH, Scenario
from simulation import Simulation

HERE = Path(__file__).resolve().parent
CASES = json.loads((HERE / "parity_script.json").read_text())["cases"]


def merge(base, extra):
    for k, v in extra.items():
        if isinstance(v, dict):
            merge(base[k], v)
        else:
            base[k] = v


def run_python(spec):
    data = json.loads(SCENARIO_PATH.read_text())
    merge(data, spec["overrides"])
    sim = Simulation(Scenario(data=data))
    out = []
    for t in range(1, spec["ticks"] + 1):
        sim.update()
        for step in [s for s in spec["steps"] if s["tick"] == t]:
            cmd = step["cmd"]
            pending = sim.get_state()["pending"]
            if cmd["type"] == "override_first":
                if pending:
                    sim.handle_command({"type": "override", "id": pending[0]["id"], "zone": cmd["zone"]})
            elif cmd["type"] == "approve_first":
                if pending:
                    sim.handle_command({"type": "approve", "id": pending[0]["id"]})
            else:
                sim.handle_command(cmd)
        muted = any(a <= t <= b for a, b in spec["no_auto_approve"])
        if spec["auto_approve_every"] and not muted and t % spec["auto_approve_every"] == 0 \
                and sim.comms == "normal":
            for p in sim.get_state()["pending"]:
                sim.handle_command({"type": "approve", "id": p["id"]})
        if t % spec["sample_every"] == 0:
            out.append(sim.get_state())
    return json.loads(json.dumps(out))


def diff(a, b, path=""):
    """First difference between two JSON values, or None."""
    if isinstance(a, dict) and isinstance(b, dict):
        if set(a) != set(b):
            return f"{path}: keys differ {sorted(set(a) ^ set(b))}"
        for k in a:
            d = diff(a[k], b[k], f"{path}.{k}")
            if d:
                return d
        return None
    if isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            return f"{path}: length {len(a)} != {len(b)}"
        for i, (x, y) in enumerate(zip(a, b)):
            d = diff(x, y, f"{path}[{i}]")
            if d:
                return d
        return None
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) \
            and not isinstance(a, bool) and not isinstance(b, bool):
        return None if abs(a - b) <= 1e-5 else f"{path}: {a} != {b}"
    return None if a == b else f"{path}: {a!r} != {b!r}"


@pytest.mark.skipif(shutil.which("node") is None, reason="Node.js not installed")
@pytest.mark.parametrize("index", range(len(CASES)), ids=[c["name"] for c in CASES])
def test_python_and_js_engines_agree(index):
    result = subprocess.run(["node", str(HERE / "parity_runner.js"), str(index)],
                            capture_output=True, text=True, check=True)
    js_states = json.loads(result.stdout)
    py_states = run_python(CASES[index])
    assert len(js_states) == len(py_states)
    for py, js in zip(py_states, js_states):
        d = diff(py, js, f"tick{py['tick']}")
        assert d is None, d
