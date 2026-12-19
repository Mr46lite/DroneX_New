# Key Decisions

| Milestone | Decision | Why |
| :--- | :--- | :--- |
| Architecture | Keep hybrid FastAPI `/ws` + standalone JS engine sharing `frontend/scenario.json` | Works offline/GitHub Pages and stays identical to backend via `test_parity.py`. |
| Guardrails | Split `simulation.py`, `engine.js`, `app.js`, and `style.css` into `< 150`-line modules with zero build step | Enforces modularity while staying compatible with static serving, GitHub Pages, and Node parity runner. |
| Map & Zoom | Clamp Leaflet to `minZoom: 10, maxZoom: 16`, padded `maxBounds`, `glMap.resize()`, disabled limit buttons, and `--drone-scale` | Eliminates blank tiles, void edges, resize clipping, dead zoom clicks, and oversized drones at far zooms. |
| Geofence & Clarity | Clip zone polygons to `scenario.polygon` (Sutherland-Hodgman), add active `Scanning` highlight, flight trails, legend, and route anchoring | Keeps all 68 blocks flush inside the boundary and makes scanned progress visibly traceable without altering engine parity. |
| Cache | Add `Cache-Control: no-cache` middleware in `backend/main.py` plus `?v=2` asset query strings | Prevents browsers from serving stale cached CSS/JS (such as the old `position: relative` drone offset bug). |
| Markers | Keep `.drone-icon-container` `position: absolute` with inner flex wrapper and exact `iconSize`/`iconAnchor` + `border-box` | Fixes `+22px` cumulative vertical drone stacking and off-center base/obstacle/civilian markers. |
| Override | Reject overrides to `blocked` zones and skip duplicate active/backlog dispatches | Prevents silent dropped deliveries and double-flying suppliers to the same zone. |
| Reconnect | Background retries probe backend and show `● Live ready` instead of replacing active standalone work | Avoids wiping a live demo mid-session on Render cold-start wakeups. |
| Secrets | No API keys used; `.env.local` and `.playwright-mcp/` added to `.gitignore` | Prevents accidental secret or test-artifact uploads. |
| Contract | Left `docs/contract.md` untouched during fixes | Preserves teammate PR-approval rule noted in `DroneX_handoff_v2.md`. |
