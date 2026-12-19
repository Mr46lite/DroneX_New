/* User interactions: zone picking, obstacle mode, fleet drawer, weather, zoom, keyboard. */
(function (root) {
  "use strict";

  const UI = root.DroneXUI;
  const { $, esc } = UI;

  function bindActions(ctx) {
    function setObstacleMode(on) {
      ctx.obstacleMode = on;
      $("btn-obstacle").textContent = "Drop Obstacle: " + (on ? "ON" : "OFF");
      $("btn-obstacle").classList.toggle("active", on);
      $("map").classList.toggle("crosshair", on || ctx.pickFor !== null);
    }

    function cancelPick() {
      ctx.pickFor = null;
      $("pick-banner").hidden = true;
      $("map").classList.toggle("crosshair", ctx.obstacleMode);
    }

    function startPick(id) {
      const p = ctx.latest && ctx.latest.pending.find((x) => x.id === id);
      if (!p) return;
      setObstacleMode(false);
      ctx.pickFor = id;
      $("pick-banner").hidden = false;
      $("pick-banner").innerHTML = `<span>Click an unblocked zone to send ${esc(p.drone_id)} instead of ${esc(p.target_zone)}</span>` +
                                   '<button id="pick-cancel" type="button">Cancel</button>';
      $("pick-cancel").onclick = cancelPick;
      $("map").classList.add("crosshair");
    }

    function setFleetOpen(open) {
      $("left-panel").classList.toggle("open", open);
      document.body.classList.toggle("fleet-open", open);
      $("btn-fleet").setAttribute("aria-expanded", String(open));
    }

    function closeWeather() { $("weather-panel").style.display = "none"; }

    ctx.cancelPick = cancelPick;
    ctx.setObstacleMode = setObstacleMode;
    ctx.onZoneClick = (zoneId) => {
      if (ctx.pickFor) {
        ctx.send({ type: "override", id: ctx.pickFor, zone: zoneId });
        cancelPick();
      } else if (ctx.obstacleMode) {
        ctx.send({ type: "block", zone: zoneId });
      }
    };

    $("proposal-list").addEventListener("click", (ev) => {
      const btn = ev.target.closest("button[data-act]");
      if (!btn) return;
      const id = btn.closest(".prop").dataset.id;
      if (btn.dataset.act === "approve") ctx.send({ type: "approve", id });
      else startPick(id);
    });

    const focusCard = (ev) => {
      const card = ev.target.closest(".drone-card");
      if (card) ctx.droneCtrl.focusDrone(card.dataset.id);
    };
    $("drone-list").addEventListener("click", focusCard);
    $("drone-list").addEventListener("keydown", (ev) => {
      if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); focusCard(ev); }
    });

    $("btn-obstacle").onclick = () => { cancelPick(); setObstacleMode(!ctx.obstacleMode); };
    $("btn-clear").onclick = () => ctx.send({ type: "clear_blocks" });
    $("btn-blackout").onclick = () => ctx.send({ type: "blackout" });
    $("btn-randomize").onclick = () => ctx.send({ type: "randomize_survivors", seed: Date.now() });
    $("btn-add-scanner").onclick = () => ctx.send({ type: "add_drone", drone_type: "scanner" });
    $("btn-rem-scanner").onclick = () => ctx.send({ type: "remove_drone", drone_type: "scanner" });
    $("btn-add-supplier").onclick = () => ctx.send({ type: "add_drone", drone_type: "supplier" });
    $("btn-rem-supplier").onclick = () => ctx.send({ type: "remove_drone", drone_type: "supplier" });
    $("btn-reset").onclick = () => {
      cancelPick();
      setObstacleMode(false);
      closeWeather();
      ctx.droneCtrl.resetOverlays();
      ctx.mapCtrl.fit();
      ctx.send({ type: "reset" });
    };
    $("btn-weather").onclick = () => {
      const p = $("weather-panel");
      p.style.display = p.style.display === "block" ? "none" : "block";
    };
    $("weather-close").onclick = closeWeather;
    $("btn-fleet").onclick = () => setFleetOpen(!$("left-panel").classList.contains("open"));
    $("btn-zoom-in").onclick = () => ctx.mapCtrl.map.zoomIn();
    $("btn-zoom-out").onclick = () => ctx.mapCtrl.map.zoomOut();
    $("btn-zoom-fit").onclick = () => ctx.mapCtrl.fit();
    document.querySelectorAll('input[name="wx"]').forEach((r) =>
      r.addEventListener("change", (e) => ctx.send({ type: "weather", value: e.target.value })));
    $("mode-badge").onclick = () => {
      if (ctx.mode === "standalone") ctx.connectBackend(true);
    };
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { cancelPick(); setObstacleMode(false); closeWeather(); setFleetOpen(false); }
    });
  }

  UI.bindActions = bindActions;
})(typeof self !== "undefined" ? self : this);
