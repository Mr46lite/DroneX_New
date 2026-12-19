/* Leaflet map setup (bounded zoom, dark tiles, base/zone/civilian/obstacle layers). */
(function (root) {
  "use strict";

  const UI = root.DroneXUI;
  const { config, $, frameMission, clipToPolygon } = UI;

  function addDarkBaseLayer(map) {
    try {
      const glLayer = L.maplibreGL({
        style: "https://tiles.openfreemap.org/styles/dark",
        attribution: "© OpenFreeMap",
      }).addTo(map);
      const glMap = glLayer.getMaplibreMap && glLayer.getMaplibreMap();
      if (glMap) {
        glMap.on("styleimagemissing", (ev) => {
          if (ev.id && !glMap.hasImage(ev.id)) {
            glMap.addImage(ev.id, { width: 1, height: 1, data: new Uint8Array(4) });
          }
        });
      }
      return glMap || null;
    } catch (e) {
      L.tileLayer("https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png", {
        attribution: "© OpenStreetMap contributors, © CARTO",
        subdomains: "abcd",
        maxZoom: config.MAX_ZOOM,
        minZoom: config.MIN_ZOOM,
      }).addTo(map);
      return null;
    }
  }

  function createMapController(ctx) {
    const { scenario } = ctx;
    const base = [scenario.base.lat, scenario.base.lng];
    const missionBounds = L.polygon(scenario.polygon).getBounds();
    const map = L.map("map", {
      zoomControl: false,
      minZoom: config.MIN_ZOOM,
      maxZoom: config.MAX_ZOOM,
      maxBounds: missionBounds.pad(0.85),
      maxBoundsViscosity: 0.7,
      wheelPxPerZoomLevel: 90,
    });
    frameMission(map, missionBounds);
    const glMap = addDarkBaseLayer(map);
    const syncMapSize = () => {
      map.invalidateSize({ animate: false });
      if (glMap) glMap.resize();
    };
    const syncZoomUI = () => {
      const z = map.getZoom();
      const mapEl = $("map");
      if (mapEl) mapEl.style.setProperty("--drone-scale", z <= 10 ? "0.52" : z === 11 ? "0.68" : z === 12 ? "0.84" : "1");
      if ($("btn-zoom-out")) $("btn-zoom-out").disabled = z <= config.MIN_ZOOM;
      if ($("btn-zoom-in")) $("btn-zoom-in").disabled = z >= config.MAX_ZOOM;
    };
    map.on("zoomend", syncZoomUI);
    syncZoomUI();

    const baseMarker = L.marker(base, {
      icon: L.divIcon({ className: "base-station", html: "H", iconSize: [36, 36], iconAnchor: [18, 18] }),
      interactive: false,
    }).addTo(map);
    L.polygon(scenario.polygon, {
      color: "#38bdf8", weight: 2, dashArray: "6 6", fill: false, interactive: false,
    }).addTo(map);

    window.addEventListener("resize", syncMapSize);

    const zoneLayers = new Map();
    const civilians = new Map();
    const obstacles = new Map();
    const zoneStyle = (z, scanning) =>
      config.ZONE_STYLE[z.status === "blocked" ? "blocked" : z.aided ? "aided" : scanning ? "scanning" : z.status];
    const zoneLabel = (id) => {
      const st = ctx.latest;
      const z = st && st.zones.find((x) => x.id === id);
      if (!z) return id;
      const sc = st.drones.find((d) => d.type === "scanner" && d.status === "scanning" && d.target === id &&
        Math.hypot(d.lat - z.lat, d.lng - z.lng) < st.meta.cell * 0.25);
      const state = z.aided ? "aided" : sc ? `scanning (${sc.id})` : z.status.replace("_", " ");
      return `${z.id} · ${state}`;
    };

    function toggleMarker(store, id, wanted, latlng, className, size) {
      if (wanted && !store.has(id)) {
        const icon = L.divIcon({ className, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
        store.set(id, L.marker(latlng, { icon, interactive: false }).addTo(map));
      } else if (!wanted && store.has(id)) {
        map.removeLayer(store.get(id));
        store.delete(id);
      }
    }

    function syncZones(st) {
      const half = st.meta.cell / 2;
      const zById = new Map(st.zones.map((z) => [z.id, z]));
      const scanningIds = new Set();
      for (const d of st.drones) {
        if (d.type === "scanner" && d.status === "scanning" && d.target) {
          const tz = zById.get(d.target);
          if (tz && Math.hypot(d.lat - tz.lat, d.lng - tz.lng) < st.meta.cell * 0.25) scanningIds.add(tz.id);
        }
      }
      for (const z of st.zones) {
        let item = zoneLayers.get(z.id);
        if (!item) {
          const rect = [
            [z.lat - half, z.lng - half], [z.lat - half, z.lng + half],
            [z.lat + half, z.lng + half], [z.lat + half, z.lng - half],
          ];
          const shape = clipToPolygon(rect, scenario.polygon);
          const poly = L.polygon(shape, zoneStyle(z, false));
          poly.on("click", () => ctx.onZoneClick && ctx.onZoneClick(z.id));
          poly.bindTooltip(() => zoneLabel(z.id), { sticky: true, className: "zone-tip" });
          poly.addTo(map);
          item = { rect: poly, key: "" };
          zoneLayers.set(z.id, item);
        }
        const scanning = scanningIds.has(z.id);
        const key = z.status + (z.aided ? "+aided" : "") + (scanning ? "+scan" : "");
        if (key !== item.key) { item.rect.setStyle(zoneStyle(z, scanning)); item.key = key; }
        toggleMarker(civilians, z.id, z.status === "survivor_found" && !z.aided, [z.lat, z.lng], "civilian-marker", 12);
        toggleMarker(obstacles, z.id, z.status === "blocked", [z.lat, z.lng], "obstacle-marker", 20);
      }
    }

    function fit() {
      syncMapSize();
      frameMission(map, missionBounds);
      syncZoomUI();
    }

    return { map, base, baseMarker, missionBounds, syncZones, fit };
  }

  UI.createMapController = createMapController;
})(typeof self !== "undefined" ? self : this);
