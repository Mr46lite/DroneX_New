/* Shared constants and small utilities for the DroneX dashboard UI. */
(function (root) {
  "use strict";

  const speedParam = Number(new URLSearchParams(location.search).get("speed"));
  const SPEED = speedParam > 0 ? Math.min(20, speedParam) : 1;

  const config = {
    SPEED,
    TICK_MS: 1000 / SPEED,
    CONNECT_TIMEOUT_MS: 3500,
    RETRY_MS: 20000,
    DEFAULT_BACKEND: "wss://dronex-u0pn.onrender.com/ws",
    MIN_DRONES: 1,
    MAX_SCANNERS: 24,
    MAX_SUPPLIERS: 16,
    MIN_ZOOM: 10,
    MAX_ZOOM: 16,
    COLORS: { scanner: "#38bdf8", supplier: "#facc15" },
    STATUS_LABEL: {
      idle: "IDLE", deploying: "DEPLOYING", scanning: "SWEEPING",
      delivering: "DELIVERING", returning: "RETURNING", charging: "CHARGING",
    },
    ZONE_STYLE: {
      unscanned:      { color: "#475569", weight: 1, fillColor: "#38bdf8", fillOpacity: 0.05 },
      scanning:       { color: "#38bdf8", weight: 2, fillColor: "#38bdf8", fillOpacity: 0.24 },
      scanned:        { color: "#166534", weight: 1, fillColor: "#4ade80", fillOpacity: 0.18 },
      survivor_found: { color: "#ef4444", weight: 2, fillColor: "#ef4444", fillOpacity: 0.3 },
      aided:          { color: "#22c55e", weight: 2, fillColor: "#22c55e", fillOpacity: 0.36 },
      blocked:        { color: "#ea580c", weight: 2, fillColor: "#f97316", fillOpacity: 0.36 },
    },
  };

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fatal = (msg) => { $("term-status").textContent = "[ERROR] " + msg; };

  function backendUrl() {
    const q = new URLSearchParams(location.search).get("backend");
    if (q === "off") return null;
    if (q) return q;
    if (location.protocol === "file:" || location.hostname.endsWith("github.io")) return config.DEFAULT_BACKEND;
    return (location.protocol === "https:" ? "wss://" : "ws://") + location.host + "/ws";
  }

  function compatible(st, scenario, engine) {
    return st && st.meta && st.meta.scenario === scenario.name && st.meta.zone_count === engine.zones.length;
  }

  function frameMission(map, missionBounds) {
    const narrow = window.innerWidth <= 1024;
    map.fitBounds(missionBounds, narrow
      ? { paddingTopLeft: [16, 170], paddingBottomRight: [16, 140], maxZoom: 13, animate: false }
      : { paddingTopLeft: [324, 24], paddingBottomRight: [316, 178], maxZoom: 13, animate: false });
  }

  function clipToPolygon(subject, clip) {
    let area = 0;
    for (let i = 0; i < clip.length; i++) {
      const a = clip[i], b = clip[(i + 1) % clip.length];
      area += a[1] * b[0] - b[1] * a[0];
    }
    const sign = area >= 0 ? 1 : -1;
    let out = subject.slice();
    for (let i = 0; i < clip.length && out.length; i++) {
      const a = clip[i], b = clip[(i + 1) % clip.length];
      const cross = (p) => sign * ((b[1] - a[1]) * (p[0] - a[0]) - (b[0] - a[0]) * (p[1] - a[1]));
      const input = out;
      out = [];
      let s = input[input.length - 1];
      let sIn = cross(s) >= -1e-12;
      for (const e of input) {
        const eIn = cross(e) >= -1e-12;
        if (eIn !== sIn) {
          const ds = cross(s), de = cross(e);
          const t = ds / (ds - de);
          out.push([s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]);
        }
        if (eIn) out.push(e);
        s = e; sIn = eIn;
      }
    }
    return out.length >= 3 ? out : subject;
  }

  root.DroneXUI = root.DroneXUI || {};
  Object.assign(root.DroneXUI, { config, $, esc, fatal, backendUrl, compatible, frameMission, clipToPolygon });
})(typeof self !== "undefined" ? self : this);
