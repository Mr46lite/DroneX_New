# File Map

| File Path | Purpose | Main Functions |
| :--- | :--- | :--- |
| `.gitignore` | Ignores caches, virtualenvs, `.env`, `.env.local`, and `.playwright-mcp/`. | None (config) |
| `README.md` | Project overview, controls, demo script, run instructions, and team credits. | None (docs) |
| `docs/contract.md` | Shared JSON WebSocket/REST contract between backend and dashboard. | None (docs) |
| `.github/workflows/tests.yml` | Runs pytest (with Node for JS parity) on pushes and PRs. | None (CI) |
| `.github/workflows/pages.yml` | Deploys `frontend/` to GitHub Pages on `main` updates. | None (CI) |
| `backend/requirements.txt` | Pinned Python dependencies for FastAPI, Uvicorn, pytest, httpx. | None (config) |
| `backend/conftest.py` | Adds `backend/` to `sys.path` for pytest imports. | None (config) |
| `backend/main.py` | FastAPI server exposing `/ws`, `POST /reset`, static `frontend/`, and `no-cache` headers. | `revalidate_static`, `broadcast`, `simulation_loop`, `ws_endpoint`, `reset` |
| `backend/scenario.py` | Loads `frontend/scenario.json` and builds the polygon zone grid. | `build_zones`, `Scenario` |
| `backend/planning.py` | Geometry, strip assignment, lawnmower ordering, and A* routing. | `get_distance`, `point_in_polygon`, `assign_strips`, `boustrophedon_order`, `a_star_route` |
| `backend/agents.py` | Drone motion and Coordinator proposal/supplier selection. | `Drone`, `Coordinator` |
| `backend/simulation.py` | Core `Simulation` world setup, helpers, and tick loop. | `Simulation`, `reset`, `update` |
| `backend/sim_scanners.py` | Scanner stepping, work stealing, and scan completion mixin. | `ScannerMixin` |
| `backend/sim_suppliers.py` | Supplier delivery, duplicate guard, and coordinator dispatch mixin. | `SupplierMixin` |
| `backend/sim_battery.py` | Battery drain, charging, low-battery recall, and return-to-base mixin. | `BatteryMixin` |
| `backend/sim_events.py` | Events, spawning, blackouts, obstacles, fleet add/remove, randomize mixin. | `EventsMixin` |
| `backend/sim_commands.py` | Sweep cycles, override validation, command handling, and state export. | `CommandsMixin` |
| `backend/test_main.py` | Tests static file serving, WebSocket stream, and `/reset`. | `test_*` |
| `backend/test_sim.py` | Core engine behavior and contract tests. | `test_*` |
| `backend/test_sim_extra.py` | Regression tests for blocked overrides, dupes, blackout removal, logs. | `test_*` |
| `backend/test_parity.py` | Runs Python and Node JS engines side by side and diffs states. | `run_python`, `diff`, `test_python_and_js_engines_agree` |
| `backend/parity_runner.js` | Node harness executing `frontend/engine.js` for parity tests. | None (script) |
| `backend/parity_script.json` | Scripted command sequences for Python/JS parity verification. | None (data) |
| `frontend/scenario.json` | Single source of truth for Chennai polygon, fleet, params, events. | None (config) |
| `frontend/index.html` | Dashboard markup, inline SVG favicon, accessible controls, script order. | None (markup) |
| `frontend/style.css` | Core dark theme tokens, panels, scrollbars, controls, badges, banners. | None (styles) |
| `frontend/style-map.css` | Drone cards, centered markers, dark popups, zoom UI, mobile layout. | None (styles) |
| `frontend/engine.js` | Standalone `Engine` entrypoint combining modular engine parts. | `Engine`, `reset`, `update` |
| `frontend/engine-geom.js` | JS geometry, sweep order, clearance, and zone grid builder. | `getDistance`, `pointInPolygon`, `assignStrips`, `buildZones` |
| `frontend/engine-astar.js` | JS `MinHeap` and A* route planner matching `planning.py`. | `aStarRoute` |
| `frontend/engine-agents.js` | JS `Drone` and `Coordinator` matching `agents.py`. | `Drone`, `Coordinator` |
| `frontend/engine-scanners.js` | JS scanner stepping and work-stealing mixin. | `_stepScanner`, `_rebalanceTo`, `_finishScan` |
| `frontend/engine-suppliers.js` | JS supplier delivery, duplicate guard, and dispatch mixin. | `_stepSupplier`, `_dispatch`, `_execute` |
| `frontend/engine-battery.js` | JS battery drain, charging, recall, and return-to-base mixin. | `_drain`, `_charge`, `_recall`, `_flyHome` |
| `frontend/engine-events.js` | JS world events, obstacles, fleet add/remove, and randomize mixin. | `_block`, `_clearBlocks`, `_addDrone`, `_removeDrone` |
| `frontend/engine-commands.js` | JS sweep cycles, override validation, commands, and state export. | `_applyOverride`, `handleCommand`, `getState` |
| `frontend/ui-config.js` | UI constants, `scanning` style, polygon clipper, URL, and `frameMission` helpers. | `config`, `$`, `esc`, `backendUrl`, `frameMission`, `clipToPolygon` |
| `frontend/ui-map.js` | Bounded Leaflet/MapLibre map, clipped zones, scanning highlight, zoom UI & drone scale. | `createMapController` |
| `frontend/ui-drones.js` | Scaled drone icons, anchored gliding routes, flight trails, live popups, resets. | `createDroneController` |
| `frontend/ui-panels.js` | Sorted telemetry cards, mission bar, proposals, log, status badge. | `createPanelController` |
| `frontend/ui-actions.js` | Pick banner, obstacle mode, fleet drawer, weather, zoom, keyboard. | `bindActions` |
| `frontend/ui-net.js` | WebSocket connect, compatibility check, non-destructive probe. | `createNetController` |
| `frontend/app.js` | Dashboard bootstrap wiring engine, UI modules, and `window.dronex`. | `onState`, `startStandalone` |
