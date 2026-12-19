// Runs one case of parity_script.json against frontend/engine.js and prints the sampled
// states as JSON. Used by test_parity.py (its Python twin is run_python there).
// Usage: node parity_runner.js <case index>
const fs = require("fs");
const path = require("path");
const { Engine } = require("../frontend/engine.js");

const scenario = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "frontend", "scenario.json"), "utf8"));
const script = JSON.parse(fs.readFileSync(path.join(__dirname, "parity_script.json"), "utf8"));
const spec = script.cases[Number(process.argv[2] || 0)];

function merge(base, extra) {
  for (const k of Object.keys(extra)) {
    if (extra[k] && typeof extra[k] === "object" && !Array.isArray(extra[k])) merge(base[k], extra[k]);
    else base[k] = extra[k];
  }
}
merge(scenario, spec.overrides);

const sim = new Engine(scenario);
const out = [];
for (let t = 1; t <= spec.ticks; t++) {
  sim.update();
  for (const step of spec.steps.filter((s) => s.tick === t)) {
    const cmd = step.cmd;
    const pending = sim.getState().pending;
    if (cmd.type === "override_first") { if (pending.length) sim.handleCommand({ type: "override", id: pending[0].id, zone: cmd.zone }); }
    else if (cmd.type === "approve_first") { if (pending.length) sim.handleCommand({ type: "approve", id: pending[0].id }); }
    else sim.handleCommand(cmd);
  }
  const muted = spec.no_auto_approve.some(([a, b]) => t >= a && t <= b);
  if (spec.auto_approve_every && !muted && t % spec.auto_approve_every === 0 && sim.comms === "normal") {
    for (const p of sim.getState().pending) sim.handleCommand({ type: "approve", id: p.id });
  }
  if (t % spec.sample_every === 0) out.push(sim.getState());
}
process.stdout.write(JSON.stringify(out));
