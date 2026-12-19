/* WebSocket backend connection, compatibility check, and non-destructive background probe. */
(function (root) {
  "use strict";

  const UI = root.DroneXUI;
  const { config, backendUrl, compatible } = UI;

  function createNetController(ctx, onState, setMode, startStandalone, stopStandalone) {
    let ws = null, retryTimer = null, attempting = false;

    function scheduleRetry() {
      clearTimeout(retryTimer);
      if (!ctx.backendReady) retryTimer = setTimeout(() => connectBackend(false), config.RETRY_MS);
    }

    function connectBackend(forceSwitch) {
      const url = backendUrl();
      if (!url) { startStandalone("Backend disabled (?backend=off)."); return; }
      if (attempting || ws) return;
      attempting = true;
      const isInitial = !ctx.interacted && ctx.mode === "connecting";
      const probeOnly = !forceSwitch && !isInitial && ctx.mode === "standalone";

      let settled = false, sock;
      const giveUp = (note) => {
        attempting = false;
        ctx.backendReady = false;
        startStandalone(note);
        scheduleRetry();
      };
      try { sock = new WebSocket(url); } catch (e) { giveUp("Backend address is invalid."); return; }

      const timer = setTimeout(() => {
        if (!settled) { settled = true; sock.close(); giveUp("Backend not reachable, retrying every 20 s."); }
      }, config.CONNECT_TIMEOUT_MS);

      sock.onmessage = (ev) => {
        let st;
        try { st = JSON.parse(ev.data); } catch (e) { return; }
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          attempting = false;
          if (!compatible(st, ctx.scenario, ctx.engine)) {
            sock.close();
            giveUp("Backend runs a different scenario, staying standalone.");
            return;
          }
          if (probeOnly || (ctx.interacted && !forceSwitch)) {
            ctx.backendReady = true;
            sock.close();
            ctx.panels.setStatusLine();
            return;
          }
          ws = sock;
          stopStandalone();
          ctx.cancelPick && ctx.cancelPick();
          ctx.setObstacleMode && ctx.setObstacleMode(false);
          setMode("live", url);
        }
        if (ws === sock) onState(st);
      };
      sock.onclose = () => {
        clearTimeout(timer);
        if (!settled) { settled = true; giveUp("Backend not reachable, retrying every 20 s."); return; }
        if (ws === sock) {
          ws = null;
          ctx.engine.reset();
          ctx.backendReady = false;
          startStandalone("Backend connection lost, retrying every 20 s.");
          scheduleRetry();
        }
      };
      sock.onerror = () => {};
    }

    function send(cmd) {
      ctx.interacted = true;
      if (ctx.mode === "live" && ws && ws.readyState === 1) {
        ws.send(JSON.stringify(cmd));
      } else {
        ctx.engine.handleCommand(cmd);
        onState(ctx.engine.getState());
      }
    }

    return { connectBackend, send };
  }

  UI.createNetController = createNetController;
})(typeof self !== "undefined" ? self : this);
