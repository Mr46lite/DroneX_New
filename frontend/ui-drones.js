/* Drone markers, smooth inter-tick gliding, route polylines, and live popups. */
(function (root) {
  "use strict";

  const UI = root.DroneXUI;
  const { config, esc } = UI;

  function createDroneController(ctx) {
    const { map, base } = ctx.mapCtrl;
    const drones = new Map();
    let basePopup = null;

    function droneIcon(d, ring) {
      return L.divIcon({
        className: "drone-icon-container",
        html: `<div class="drone-icon-inner">${ring ? '<div class="scanner-ring"></div>' : ""}
          <svg width="40" height="40" viewBox="0 0 100 100" style="z-index: 5; position: relative;">
            <ellipse cx="22" cy="22" rx="16" ry="6" fill="#64748b" transform="rotate(-45 22 22)"/>
            <ellipse cx="78" cy="22" rx="16" ry="6" fill="#64748b" transform="rotate(45 78 22)"/>
            <ellipse cx="22" cy="78" rx="16" ry="6" fill="#64748b" transform="rotate(45 22 78)"/>
            <ellipse cx="78" cy="78" rx="16" ry="6" fill="#64748b" transform="rotate(-45 78 78)"/>
            <circle cx="22" cy="22" r="8" fill="#334155"/><circle cx="78" cy="22" r="8" fill="#334155"/>
            <circle cx="22" cy="78" r="8" fill="#334155"/><circle cx="78" cy="78" r="8" fill="#334155"/>
            <path d="M 22 22 L 78 78 M 78 22 L 22 78" stroke="#cbd5e1" stroke-width="10" stroke-linecap="round"/>
            <circle cx="50" cy="50" r="22" fill="${config.COLORS[d.type]}" stroke="#ffffff" stroke-width="3"/>
            <text x="50" y="55" font-size="20" font-weight="bold" fill="#0f172a" text-anchor="middle"
                  dominant-baseline="middle">${esc(d.id)}</text>
          </svg></div>`,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
      });
    }

    function popupHtml(id) {
      const d = ctx.latest && ctx.latest.drones.find((x) => x.id === id);
      if (!d) return esc(id);
      return `<b>${esc(d.id)}</b> (${esc(d.type)})<br>Status: ${config.STATUS_LABEL[d.status]}<br>` +
             `Battery: ${d.battery}%<br>Target: ${esc(d.target || "-")}<br>` +
             `${d.type === "scanner" ? "Zones queued" : "Deliveries queued"}: ${d.queue}`;
    }

    function createEntry(d, now, dur) {
      const trail = L.polyline([], {
        color: d.type === "scanner" ? "#4ade80" : "#facc15", weight: 2, opacity: 0.36, interactive: false,
      }).addTo(map);
      return {
        marker: null, route: null, trail, trailPts: [], routeTail: [], iconKey: "",
        cur: [d.lat, d.lng], from: [d.lat, d.lng], to: [d.lat, d.lng], t0: now, dur,
      };
    }

    function applyDrones(st, now, dur, move) {
      const alive = new Set(st.drones.map((d) => d.id));
      for (const [id, v] of drones) {
        if (!alive.has(id)) {
          if (v.marker) map.removeLayer(v.marker);
          if (v.route) map.removeLayer(v.route);
          map.removeLayer(v.trail);
          drones.delete(id);
        }
      }
      for (const d of st.drones) {
        let v = drones.get(d.id);
        if (!v) { v = createEntry(d, now, dur); drones.set(d.id, v); }
        if (move) {
          v.from = ctx.snapNext ? [d.lat, d.lng] : v.cur;
          v.to = [d.lat, d.lng]; v.t0 = now; v.dur = dur;
          if (ctx.snapNext) v.cur = [d.lat, d.lng];
          const flying = d.status !== "idle" && d.status !== "charging";
          if (flying) {
            const last = v.trailPts[v.trailPts.length - 1];
            if (!last || Math.hypot(last[0] - d.lat, last[1] - d.lng) > 1e-4) {
              v.trailPts.push([d.lat, d.lng]);
              if (v.trailPts.length > 36) v.trailPts.shift();
              v.trail.setLatLngs(v.trailPts);
            }
          }
        }
        const visible = d.status !== "idle" && d.status !== "charging";
        const ring = d.type === "scanner" && (d.status === "scanning" || d.status === "deploying");
        const iconKey = d.type + (ring ? "|ring" : "");
        if (visible && !v.marker) {
          v.marker = L.marker(v.cur, { icon: droneIcon(d, ring), zIndexOffset: 1000 }).addTo(map);
          v.marker.bindPopup(() => popupHtml(d.id));
          v.iconKey = iconKey;
          v.route = L.polyline([], {
            color: config.COLORS[d.type], weight: 1.5, opacity: 0.55, dashArray: "4 6", interactive: false,
          }).addTo(map);
        } else if (!visible && v.marker) {
          map.removeLayer(v.marker); map.removeLayer(v.route);
          v.marker = v.route = null; v.routeTail = [];
        }
        if (v.marker) {
          if (iconKey !== v.iconKey) { v.marker.setIcon(droneIcon(d, ring)); v.iconKey = iconKey; }
          if (v.marker.isPopupOpen()) v.marker.setPopupContent(popupHtml(d.id));
          v.routeTail = d.route;
          v.route.setStyle({ opacity: d.route.length ? 0.55 : 0 });
          v.route.setLatLngs(d.route.length ? [v.cur, ...d.route] : []);
        }
      }
      if (basePopup && map.hasLayer(basePopup) && basePopup._droneId) {
        const bd = st.drones.find((x) => x.id === basePopup._droneId);
        if (!bd || (bd.status !== "idle" && bd.status !== "charging")) map.closePopup(basePopup);
        else basePopup.setContent(popupHtml(bd.id));
      }
    }

    function clearTrails() {
      for (const v of drones.values()) { v.trailPts = []; v.trail.setLatLngs([]); }
    }

    function resetOverlays() {
      clearTrails();
      basePopup = null;
      map.closePopup();
    }

    function focusDrone(id) {
      const v = drones.get(id);
      if (!v) return;
      map.closePopup();
      basePopup = null;
      map.setView(v.cur, Math.max(map.getZoom(), 13), { animate: false });
      if (v.marker) {
        v.marker.openPopup();
      } else {
        basePopup = L.popup({ offset: [0, -14] }).setLatLng(base).setContent(popupHtml(id)).openOn(map);
        basePopup._droneId = id;
      }
    }

    function frame(now) {
      for (const v of drones.values()) {
        const t = Math.min(1, (now - v.t0) / v.dur);
        v.cur = [v.from[0] + (v.to[0] - v.from[0]) * t, v.from[1] + (v.to[1] - v.from[1]) * t];
        if (v.marker) {
          v.marker.setLatLng(v.cur);
          if (v.route && v.routeTail.length) v.route.setLatLngs([v.cur, ...v.routeTail]);
        }
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    return { applyDrones, focusDrone, clearTrails, resetOverlays };
  }

  UI.createDroneController = createDroneController;
})(typeof self !== "undefined" ? self : this);
