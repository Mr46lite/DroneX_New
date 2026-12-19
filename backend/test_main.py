"""The web layer: static dashboard, WebSocket state stream and commands."""
import json

from fastapi.testclient import TestClient

import main


def test_dashboard_files_are_served():
    with TestClient(main.app) as client:
        home = client.get("/")
        assert "text/html" in home.headers["content-type"]
        assert home.headers.get("cache-control") == "no-cache"
        scenario = client.get("/scenario.json").json()
        assert scenario["name"] and scenario["polygon"]
        assert client.get("/engine.js").status_code == 200
        assert client.get("/app.js").status_code == 200
        css = client.get("/style.css")
        assert css.status_code == 200
        assert css.headers.get("cache-control") == "no-cache"


def test_websocket_sends_state_and_accepts_commands():
    with TestClient(main.app) as client:
        with client.websocket_connect("/ws") as ws:
            first = json.loads(ws.receive_text())
            assert first["tick"] == 0 and first["weather"] == "CLEAR"
            ws.send_text(json.dumps({"type": "weather", "value": "RAIN"}))
            ws.send_text("not json at all")             # must not kill the connection
            ws.send_text(json.dumps(["a", "list"]))     # valid JSON but not a command
            ws.send_text(json.dumps({"type": "weather", "value": "STORM"}))
            state = json.loads(ws.receive_text())       # next broadcast (about 1 s later)
            assert state["tick"] >= 1
            assert state["weather"] == "STORM"


def test_reset_endpoint_restarts_the_mission():
    with TestClient(main.app) as client:
        main.sim.update()
        assert main.sim.tick > 0
        assert client.post("/reset").json() == {"ok": True}
        assert main.sim.tick == 0
