# DroneX

**Coordinated multi-drone disaster response simulation: search, detect, and deliver aid, with a human commander in the loop.**

VIDEO LINK : https://drive.google.com/file/d/1zDEpt0o_G6etDWH3tuMKIT65bKh7yFcx/view?usp=sharing

DEPLOYMENT LINK : https://dronex-u0pn.onrender.com

## Problem

Floods, earthquakes and landslides destroy roads and communication links. Responders lose their live view of affected areas, manual search is slow, and survival odds fall sharply in the first 72 hours. Aid delivery to cut-off locations depends on scarce helicopters or ground teams. Scanning and delivery are usually coordinated manually and separately.

## Solution

DroneX simulates a coordinated fleet over a flood zone on the Chennai coast:

- **Scanner drones (S1, S2, ...)** sweep the zones in boustrophedon (lawnmower) order and flag zones where survivors are found.
- **Supplier drones (U1, U2, ...)** deliver aid to flagged zones.
- **Coordinator** proposes a delivery and picks a supplier. A human commander must approve or override before it flies.

The dashboard runs in two modes. In **live** mode it follows the Python backend over a WebSocket. In **standalone** mode it runs a JavaScript copy of the same engine in the browser, and keeps trying to reach the backend.

## Key Features

- A* route planning with clearance around blocked zones, and rerouting mid-mission
- Low-battery return to base (20% or less), with the unfinished work handed to another drone
- Weather settings that change battery drain (clear, rain, storm)
- Communication blackout: approve and override commands are held, then replayed on recovery
- Human-in-the-loop approve/override. Overriding sends the drone elsewhere, and the original survivor is queued for a new proposal
- Fleet size can be changed during a mission (1 to 24 scanners, 1 to 16 suppliers)
- Randomize survivor locations
- Python and JavaScript engines checked against each other by a parity test

## Using the Dashboard

| Control | What it does |
|---|---|
| Approve | Sends the proposed supplier |
| Override | Then click a zone to send the supplier there instead |
| Drop Obstacle | Then click a zone to block it |
| Clear Obstacles | Unblocks all zones and puts them back in the sweep |
| Weather Setup | Selects clear, rain or storm |
| Comms Blackout | Starts a 20-second blackout |
| Randomize | Moves the hidden survivors to 3 random zones |
| Restart | Restores the scripted mission, clears active modes, and resets the default fleet |
| Map + / − / Fit | Zooms within crisp bounds (10–16, auto-disables at limits) or reframes the mission area |
| Scanners / Suppliers - and + | Removes or adds one drone (in the fleet panel) |

On narrow screens, the **Fleet** button opens the fleet panel. A compact map legend shows **Unscanned**, **Scanning** (live active cell), **Scanned**, **Survivor**, **Aided**, and **Blocked** zones; all cells are clipped inside the dashed boundary and drones leave faint flight trails during each sweep.

URL options:

- `?speed=10` runs standalone mode faster (up to 20)
- `?backend=off` forces standalone mode
- `?backend=ws://localhost:8000/ws` connects to a chosen backend

## Demo Scenario

The mission covers 68 zones (Z1 to Z68) with 4 scanners and 2 suppliers. One tick is one second.

| Tick | Event |
|------|-------|
| 8 | Zone Z7 becomes blocked; affected routes are replanned |
| 33 | Scanner S1 battery drops to 15% and it returns to base (skipped if S1 is already there) |
| 45 | A 20-tick communications blackout begins |

Zones Z57 and Z52 hold the first survivors. The mission continues after the script: sweeps repeat after a 10-second pause, and from tick 60 new survivors can appear every 20 ticks while fewer than 3 are still unaided. Spawning uses a seeded generator, so a restart plays out the same way if you give the same commands at the same ticks. The Randomize button picks a new seed each time.

All of these values are in `frontend/scenario.json`, which both engines read.

## Architecture

```
frontend/
  index.html          Dashboard layout, legend, inline SVG icon, script order
  style.css           Core dark theme, panels, scrollbars, badges
  style-map.css       Drone cards, centered markers, legend, zoom UI, mobile layout
  app.js              Dashboard bootstrap and state sync
  ui-*.js             Modular map (clipped zones), drone (trails), panel, action, config, net
  engine.js           JavaScript engine entrypoint (standalone mode)
  engine-*.js         Modular JS engine parts mirroring backend/
  scenario.json       Area, fleet, parameters and scripted events
backend/
  main.py             FastAPI app: /ws, POST /reset, static frontend/ (no-cache)
  simulation.py       Simulation core and tick loop
  sim_*.py            Modular scanner, supplier, battery, event, and command mixins
  agents.py           Drone and Coordinator classes
  planning.py         Sweep ordering and A* routing
  scenario.py         Loads scenario.json and builds the zones
  test_sim.py         Engine tests
  test_sim_extra.py   Regression tests (blocked overrides, dupes, blackout removal, logs)
  test_main.py        Web layer tests
  test_parity.py      Compares the Python and JavaScript engines
  parity_script.json  Command scripts used by the parity test
  parity_runner.js    Runs engine.js for the parity test
docs/contract.md      State and command format
```

`backend/simulation.py` and `frontend/engine.js` implement the same rules. A change to one must be made in the other, then checked with `test_parity.py`.

The message format is described in [docs/contract.md](docs/contract.md).

## Tech Stack

- Python, FastAPI, Uvicorn, WebSockets, pytest
- Frontend: JavaScript, CSS, HTML, Leaflet and MapLibre
- Algorithms: boustrophedon sweep ordering, A* path planning
- No external AI models or APIs are used by the system.
- AI-assisted development: Claude (Anthropic) and Gemini (Google) were used as coding assistants.

## Getting Started

```bash
git clone https://github.com/Mr46lite/DroneX_New.git
cd DroneX_New/backend
pip install -r requirements.txt
uvicorn main:app --reload
```

Open http://localhost:8000.

To run without the backend:

```bash
cd frontend
python -m http.server 8000
```

Do not open `index.html` straight from disk, because the browser blocks loading `scenario.json`.

Run tests from the repository root (Node.js is needed for the parity test):

```bash
python -m pytest backend -q
```

GitHub Actions runs the tests on pushes to `main` and on pull requests. A second workflow publishes `frontend/` to GitHub Pages when it changes on `main`.

## Limitations

- This is a software simulation with virtual drones; real hardware is not integrated.
- The scripted events are fixed. Only survivor locations can be randomized.
- There is no machine-learning component; decisions are rule-based.
- The backend runs one shared mission. Anyone who can reach it can send commands; there is no login.
- No quantitative performance metrics yet.

## Future Work

Want to fix more bugs and refine the prototype

## Team - DroneX

- N KRISHNA TEJ [TEAM LEADER]
- G THEERTHA REDDY [TEAM MEMBER]
