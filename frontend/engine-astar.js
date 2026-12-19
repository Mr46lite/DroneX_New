/* MinHeap and A* route planning mirroring backend/planning.py. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory(require("./engine-geom.js"));
  } else {
    root.DroneXParts = root.DroneXParts || {};
    root.DroneXParts.astar = factory(root.DroneXParts.geom);
  }
})(typeof self !== "undefined" ? self : this, function (geom) {
  "use strict";

  const { BASE, getDistance, segmentClear } = geom;

  class MinHeap {
    constructor() { this.a = []; }
    less(x, y) { return x.f < y.f || (x.f === y.f && x.c < y.c); }
    push(item) {
      const a = this.a;
      a.push(item);
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!this.less(a[i], a[p])) break;
        [a[i], a[p]] = [a[p], a[i]];
        i = p;
      }
    }
    pop() {
      const a = this.a;
      const top = a[0];
      const last = a.pop();
      if (a.length > 0) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && this.less(a[l], a[m])) m = l;
          if (r < a.length && this.less(a[r], a[m])) m = r;
          if (m === i) break;
          [a[i], a[m]] = [a[m], a[i]];
          i = m;
        }
      }
      return top;
    }
    get size() { return this.a.length; }
  }

  function aStarRoute(start, target, blockedIds, zones, base, cell) {
    const neighborRadius = cell * 1.45;
    const startRadius = cell * 1.6;
    const clearance = cell * 0.48;
    const blocked = new Set(blockedIds);

    const nodes = new Map();
    for (const z of zones) nodes.set(z.id, [z.lat, z.lng]);
    nodes.set(BASE, [base[0], base[1]]);
    const blockedPos = [];
    for (const b of blockedIds) if (nodes.has(b)) blockedPos.push(nodes.get(b));

    const startIsId = typeof start === "string";
    const startPos = startIsId ? nodes.get(start) : [start[0], start[1]];
    if (!nodes.has(target) || blocked.has(target)) return null;
    const startId = startIsId ? start : "START";
    const allNodes = new Map(nodes);
    if (startId === "START") allNodes.set("START", startPos);

    function neighbours(nodeId) {
      const pos = allNodes.get(nodeId);
      const cands = [];
      for (const [n, p] of allNodes) {
        if (n !== nodeId && !blocked.has(n)) cands.push([getDistance(pos, p), n]);
      }
      if (nodeId === "START") {
        const near = cands.filter(([d, n]) =>
          d <= startRadius && segmentClear(pos, allNodes.get(n), blockedPos, clearance));
        if (near.length) return near;
        if (!cands.length) return [];
        let best = cands[0];
        for (const c of cands) if (c[0] < best[0]) best = c;
        return [best];
      }
      return cands.filter(([d, n]) =>
        d <= neighborRadius && segmentClear(pos, allNodes.get(n), blockedPos, clearance));
    }

    let counter = 0;
    const goalPos = nodes.get(target);
    const heap = new MinHeap();
    heap.push({ f: getDistance(startPos, goalPos), c: counter++, g: 0.0, cur: startId, path: [startId] });
    const bestG = new Map();
    while (heap.size > 0) {
      const { g, cur, path } = heap.pop();
      if (cur === target) {
        const wps = path.slice(1).map((n) => allNodes.get(n));
        while (wps.length > 1 && getDistance(wps[0], startPos) < 1e-9) wps.shift();
        return wps;
      }
      const known = bestG.has(cur) ? bestG.get(cur) : Infinity;
      if (g > known) continue;
      for (const [d, n] of neighbours(cur)) {
        const ng = g + d;
        const old = bestG.has(n) ? bestG.get(n) : Infinity;
        if (ng < old) {
          bestG.set(n, ng);
          heap.push({ f: ng + getDistance(allNodes.get(n), goalPos), c: counter++, g: ng, cur: n, path: path.concat([n]) });
        }
      }
    }
    return null;
  }

  return { aStarRoute };
});
