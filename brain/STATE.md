# Project State

- **Current Milestone:** Bug-fix, modularization, UI polish, and pre-GitHub verification complete.
- **Status:** Ready to upload/push to GitHub (`DroneX_New/` has 48 clean files, well under GitHub's 100-file browser upload limit).

## Working Now
- Python and JavaScript engines modularized (`<= 149` lines per edited/created file) and verified identical across 4 parity scenarios.
- `58` pytest tests pass (engine, web layer, regression fixes, and Python/JS parity).
- Map marker stacking, anchor offsets, stale HTTP caching, overhanging zone cells, unbounded zoom blanking, resize WebGL clipping, and mobile overlap fixed (`0` errors, `0` warnings, `0` zones outside polygon).
- Added clipped zone rendering inside the dashed boundary, `Scanning` cell highlight, fading drone flight trails, `#map-legend`, drone zoom scaling, disabled zoom limits, anchored gliding routes, and full `Restart` popup/trail reset.
- Dark popups live-update (including at-base drones), `Restart` clears override/obstacle/weather/popup/trail states, scanner cards stay grouped above suppliers, and background backend retries offer a non-destructive `Live ready` switch.

## Next Up
- User uploads `DroneX_New/` contents to GitHub via browser (and removes legacy `.GitHub/workflows/pages.yml` if still present on GitHub).
- Review `docs/contract.md` with teammate if documenting blocked-zone override rejection in the contract.

## Blockers / Open Issues
- None blocking upload. Existing minor limits remain: no backend login (single shared mission) and `StarletteDeprecationWarning` on `httpx` in tests only.
