/* Left telemetry cards, mission summary, commander proposals, terminal log, and status badge. */
(function (root) {
  "use strict";

  const UI = root.DroneXUI;
  const { config, $, esc } = UI;

  function createPanelController(ctx) {
    const cards = new Map();
    let lastProposalHtml = null;
    let lastLog = "";

    function insertCard(el, type) {
      const list = $("drone-list");
      if (type === "scanner") {
        const firstSup = list.querySelector('.drone-card[data-type="supplier"]');
        if (firstSup) { list.insertBefore(el, firstSup); return; }
      }
      list.appendChild(el);
    }

    function updateCards(st) {
      const alive = new Set(st.drones.map((d) => d.id));
      for (const [id, el] of cards) {
        if (!alive.has(id)) { el.remove(); cards.delete(id); }
      }
      const mult = ctx.scenario.weather[st.weather] || 1;
      for (const d of st.drones) {
        let el = cards.get(d.id);
        if (!el) {
          el = document.createElement("div");
          el.className = "drone-card";
          el.dataset.id = d.id;
          el.dataset.type = d.type;
          el.tabIndex = 0;
          el.setAttribute("role", "button");
          el.setAttribute("aria-label", `Focus drone ${d.id}`);
          el.innerHTML = `
            <div class="drone-header"><span>${esc(d.id)}</span><span class="v-status"></span></div>
            <div class="drone-type">${d.type === "scanner" ? "Scanner" : "Supplier"}</div>
            <div class="bat-bg"><div class="bat-fill v-fill"></div></div>
            <div class="drone-stat">
              <span>Battery: <b class="v-bat"></b></span><span>Target: <b class="v-target"></b></span>
              <span>${d.type === "scanner" ? "Zones" : "Deliveries"}: <b class="v-queue"></b></span>
              <span>Recall in: <b class="v-eta"></b></span>
            </div>`;
          insertCard(el, d.type);
          cards.set(d.id, el);
        }
        const q = (s) => el.querySelector(s);
        q(".v-status").textContent = config.STATUS_LABEL[d.status];
        q(".v-bat").textContent = d.battery + "%";
        q(".v-target").textContent = d.target || "-";
        q(".v-queue").textContent = d.queue;
        const active = d.status !== "idle" && d.status !== "charging" && d.status !== "returning";
        const secs = Math.max(0, Math.round((d.battery - ctx.scenario.params.low_battery) / (ctx.scenario.params.drain * mult)));
        q(".v-eta").textContent = active ? secs + "s" : "-";
        const fill = q(".v-fill");
        fill.style.width = d.battery + "%";
        fill.style.background = d.battery > 50 ? "#4ade80" : d.battery > ctx.scenario.params.low_battery ? "#facc15" : "#ef4444";
      }
    }

    function updateMissionBar(st) {
      const live = st.zones.filter((z) => z.status !== "blocked");
      const done = live.filter((z) => z.status === "scanned" || z.status === "survivor_found").length;
      const pct = live.length ? Math.round((done / live.length) * 100) : 0;
      $("m-tick").textContent = "Tick " + st.tick;
      $("m-sweep").textContent = "Sweep " + st.cycle;
      $("m-cov").textContent = "Coverage " + pct + "%";
      $("m-cov-fill").style.width = pct + "%";
      const blackout = st.comms === "blackout";
      $("m-comms").textContent = blackout ? `COMMS BLACKOUT ${st.blackout_left}s` : "Comms OK";
      $("m-comms").className = blackout ? "blackout" : "";
      $("m-weather").textContent = "Weather " + st.weather;
      const btn = $("btn-blackout");
      btn.disabled = blackout;
      btn.textContent = blackout ? `Blackout ${st.blackout_left}s` : "Comms Blackout";
      const radio = document.querySelector(`input[name="wx"][value="${st.weather}"]`);
      if (radio) radio.checked = true;
      const scanners = st.drones.filter((d) => d.type === "scanner").length;
      const suppliers = st.drones.filter((d) => d.type === "supplier").length;
      $("cnt-scanners").textContent = scanners;
      $("cnt-suppliers").textContent = suppliers;
      $("btn-rem-scanner").disabled = scanners <= config.MIN_DRONES;
      $("btn-add-scanner").disabled = scanners >= config.MAX_SCANNERS;
      $("btn-rem-supplier").disabled = suppliers <= config.MIN_DRONES;
      $("btn-add-supplier").disabled = suppliers >= config.MAX_SUPPLIERS;
    }

    function renderProposals(st) {
      if (ctx.pickFor && !st.pending.some((p) => p.id === ctx.pickFor)) ctx.cancelPick && ctx.cancelPick();
      let html = "";
      for (const p of st.pending) {
        const tags = (p.overridden ? '<span class="tag">OVERRIDE</span>' : "") + (p.queued ? '<span class="tag">QUEUED</span>' : "");
        html += `<div class="prop" data-id="${esc(p.id)}">
          <div class="prop-title"><span>${esc(p.id)} · ${esc(p.drone_id)} → ${esc(p.target_zone)}</span><span>${tags}</span></div>
          <div class="prop-reason">${esc(p.reason)}</div>` +
          (p.queued
            ? '<div class="empty-note">Decision queued, sent when comms return.</div>'
            : `<div class="prop-actions"><button class="btn sm" type="button" data-act="approve">Approve</button>
               <button class="btn sm ghost" type="button" data-act="override">Override</button></div>`) + "</div>";
      }
      if (!html) html = '<div class="empty-note">No pending proposals. The coordinator proposes deliveries; you approve or override them.</div>';
      if (st.waiting.length) html += `<div class="wait-note">${st.waiting.length} zone(s) waiting for a free supplier: ${esc(st.waiting.join(", "))}</div>`;
      $("commander-panel").classList.toggle("empty", st.pending.length === 0 && st.waiting.length === 0);
      if (html !== lastProposalHtml) {
        $("proposal-list").innerHTML = html;
        lastProposalHtml = html;
      }
    }

    function renderLog(st) {
      const key = st.log.join("|");
      if (key === lastLog) return;
      lastLog = key;
      $("terminal-out").innerHTML = st.log.map((line) => {
        const m = /^(Tick \d+): (.*)$/.exec(line);
        return m ? `<div class="term-entry"><span class="term-time">${esc(m[1])}</span>${esc(m[2])}</div>`
                 : `<div class="term-entry">${esc(line)}</div>`;
      }).join("");
    }

    function setStatusLine() {
      const badgeKey = ctx.mode === "standalone" && ctx.backendReady ? "ready" : ctx.mode;
      const statusText = {
        connecting: "[CONNECTING] Looking for the DroneX backend...",
        live: "[LIVE] Connected to the DroneX backend. " + ctx.modeNote,
        standalone: "[STANDALONE] Running in this browser. " + ctx.modeNote,
        ready: "[STANDALONE] Backend is online. Click the green badge to switch to live mode.",
      }[badgeKey];
      $("term-status").textContent = statusText.trim();
      const badge = $("mode-badge");
      badge.className = "badge " + badgeKey;
      badge.textContent = { connecting: "Connecting...", live: "● Live · backend", standalone: "● Standalone", ready: "● Live ready" }[badgeKey];
      badge.title = badgeKey === "ready" ? "Backend is reachable. Click to switch to the live shared mission."
        : (badgeKey === "standalone" ? "Click to look for the backend now" : ctx.modeNote);
    }

    return { updateCards, updateMissionBar, renderProposals, renderLog, setStatusLine };
  }

  UI.createPanelController = createPanelController;
})(typeof self !== "undefined" ? self : this);
