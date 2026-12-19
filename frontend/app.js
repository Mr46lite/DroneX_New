/*
 * DroneX dashboard bootstrap.
 * Connects to the Python backend over /ws when available, or runs engine.js standalone.
 */
(async function () {
  "use strict";

  const UI = window.DroneXUI;
  const { config, fatal } = UI;

  if (typeof L === "undefined" || typeof DroneXEngine === "undefined") {
    fatal("Map libraries failed to load. Check your internet connection and reload.");
    return;
  }
  let scenario;
  try {
    const res = await fetch("scenario.json", { cache: "no-cache" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    scenario = await res.json();
  } catch (e) {
    fatal("Cannot load scenario.json. Serve frontend/ over HTTP, not straight from disk.");
    return;
  }

  const engine = new DroneXEngine.Engine(scenario);
  const ctx = {
    scenario, engine, latest: null, lastAt: 0, snapNext: true,
    mode: "connecting", modeNote: "", backendReady: false, interacted: false,
    obstacleMode: false, pickFor: null,
  };
  let standaloneTimer = null;

  ctx.mapCtrl = UI.createMapController(ctx);
  ctx.droneCtrl = UI.createDroneController(ctx);
  ctx.panels = UI.createPanelController(ctx);

  function onState(st) {
    const now = performance.now();
    if (ctx.latest && st.tick < ctx.latest.tick) {
      ctx.snapNext = true;
      ctx.droneCtrl.resetOverlays();
    } else if (ctx.latest && st.cycle !== ctx.latest.cycle) {
      ctx.droneCtrl.clearTrails();
    }
    const sameTick = ctx.latest !== null && ctx.latest.tick === st.tick && !ctx.snapNext;
    const dur = ctx.snapNext || !ctx.lastAt
      ? config.TICK_MS
      : Math.min(1.5 * config.TICK_MS, Math.max(0.3 * config.TICK_MS, now - ctx.lastAt));
    ctx.latest = st;
    ctx.mapCtrl.syncZones(st);
    ctx.droneCtrl.applyDrones(st, now, dur, !sameTick);
    if (!sameTick) ctx.lastAt = now;
    ctx.snapNext = false;
    ctx.panels.updateCards(st);
    ctx.panels.updateMissionBar(st);
    ctx.panels.renderProposals(st);
    ctx.panels.renderLog(st);
  }

  function setMode(next, note) {
    ctx.mode = next;
    ctx.modeNote = note || "";
    if (next === "live") ctx.backendReady = false;
    ctx.snapNext = true;
    ctx.panels.setStatusLine();
  }

  function startStandalone(note) {
    const already = ctx.mode === "standalone" && standaloneTimer !== null;
    if (note !== undefined) ctx.modeNote = note;
    if (already) { ctx.panels.setStatusLine(); return; }
    setMode("standalone", ctx.modeNote);
    onState(engine.getState());
    standaloneTimer = setInterval(() => { engine.update(); onState(engine.getState()); }, config.TICK_MS);
  }

  function stopStandalone() {
    clearInterval(standaloneTimer);
    standaloneTimer = null;
  }

  const net = UI.createNetController(ctx, onState, setMode, startStandalone, stopStandalone);
  ctx.send = net.send;
  ctx.connectBackend = net.connectBackend;

  UI.bindActions(ctx);
  window.dronex = { send: ctx.send, get state() { return ctx.latest; }, get mode() { return ctx.mode; } };
  net.connectBackend(false);
  startStandalone("Looking for the backend...");
})();
