/* Geometry, sweep ordering, and grid zone builders for DroneXEngine. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.geom = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const BASE = "BASE";
  const round6 = (x) => Math.round(x * 1e6) / 1e6;

  function getDistance(p1, p2) {
    const dx = p1[0] - p2[0], dy = p1[1] - p2[1];
    return Math.sqrt(dx * dx + dy * dy); // sqrt, not hypot, to match Python bit for bit
  }

  function pointInPolygon(point, poly) {
    const lat = point[0], lng = point[1];
    let inside = false;
    let j = poly.length - 1;
    for (let i = 0; i < poly.length; i++) {
      const latI = poly[i][0], lngI = poly[i][1];
      const latJ = poly[j][0], lngJ = poly[j][1];
      if ((lngI > lng) !== (lngJ > lng) &&
          lat < (latJ - latI) * (lng - lngI) / (lngJ - lngI) + latI) {
        inside = !inside;
      }
      j = i;
    }
    return inside;
  }

  function assignStrips(zones, n) {
    const cols = [...new Set(zones.map((z) => z.col))].sort((a, b) => a - b);
    const count = new Map();
    for (const c of cols) count.set(c, zones.filter((z) => z.col === c).length);
    const total = zones.length;
    const strips = [];
    for (let i = 0; i < n; i++) strips.push([]);
    const owner = new Map();
    let cum = 0;
    for (const c of cols) {
      owner.set(c, Math.min(n - 1, Math.floor(((cum + count.get(c) / 2) * n) / total)));
      cum += count.get(c);
    }
    for (const z of zones) strips[owner.get(z.col)].push(z);
    return strips;
  }

  function boustrophedonOrder(zones) {
    const rows = [...new Set(zones.map((z) => z.row))].sort((a, b) => a - b);
    const order = [];
    for (const r of rows) {
      const row = zones.filter((z) => z.row === r).sort((a, b) => a.col - b.col);
      if (r % 2 === 1) row.reverse();
      for (const z of row) order.push(z.id);
    }
    return order;
  }

  function clearOf(a, b, point, clearance) {
    const abx = b[0] - a[0], aby = b[1] - a[1];
    const denom = abx * abx + aby * aby;
    let t = denom === 0 ? 0.0 : ((point[0] - a[0]) * abx + (point[1] - a[1]) * aby) / denom;
    t = Math.max(0.0, Math.min(1.0, t));
    const closest = [a[0] + t * abx, a[1] + t * aby];
    return getDistance(point, closest) > clearance;
  }

  function segmentClear(a, b, blockedPositions, clearance) {
    for (const p of blockedPositions) {
      if (getDistance(a, p) <= clearance) continue;
      if (!clearOf(a, b, p, clearance)) return false;
    }
    return true;
  }

  function routeIsClear(start, waypoints, blockedPositions, clearance) {
    let prev = [start[0], start[1]];
    for (const wp of waypoints) {
      if (!segmentClear(prev, wp, blockedPositions, clearance)) return false;
      prev = [wp[0], wp[1]];
    }
    return true;
  }

  function buildZones(polygon, cell) {
    const lats = polygon.map((p) => p[0]);
    const lngs = polygon.map((p) => p[1]);
    const minLat = Math.min(...lats), minLng = Math.min(...lngs);
    const rows = Math.ceil((Math.max(...lats) - minLat) / cell - 1e-9);
    const cols = Math.ceil((Math.max(...lngs) - minLng) / cell - 1e-9);
    const zones = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const lat = minLat + cell * (r + 0.5);
        const lng = minLng + cell * (c + 0.5);
        if (pointInPolygon([lat, lng], polygon)) {
          zones.push({
            id: "Z" + (zones.length + 1), lat: round6(lat), lng: round6(lng),
            status: "unscanned", row: r, col: c,
          });
        }
      }
    }
    return zones;
  }

  return {
    BASE, round6, getDistance, pointInPolygon, assignStrips,
    boustrophedonOrder, segmentClear, routeIsClear, buildZones,
  };
});
