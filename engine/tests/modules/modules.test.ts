// Every module type of the catalog, played with something in each input: its outputs stay
// finite and within bounds at the defaults and with every knob at its minimum and its maximum,
// and they are not silent at the defaults. A new module is covered as soon as it is built.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PatchModule, PatchSound } from "../../bindings/js/patch.ts";
import { PiezoEngine, type ModuleSpec } from "../../bindings/js/piezo_engine.ts";

const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));
const SAMPLE_RATE = 48000;
const SECONDS = 3;
const BLOCK = 32;
// Far past anything a module should put out: a bound for runaway feedback, not a level check.
const LIMIT = { audio: 16, control: 16, gate: 1.5 };

const catalog = PiezoEngine.fromModule(wasm, SAMPLE_RATE).catalog;

type Setting = "default" | "min" | "max";

function params(spec: ModuleSpec, setting: Setting): Record<string, number> {
  return Object.fromEntries(
    spec.params.map((p) => [p.id, setting === "default" ? p.default : p[setting]]),
  );
}

// The module under test, with a source of the signal each of its inputs expects: an
// oscillator for audio, a slow oscillator for control, a clock for gates.
function rig(spec: ModuleSpec, setting: Setting): PatchSound {
  const drivers: PatchModule[] = [
    { id: "drive-audio", type: "osc", params: {} },
    { id: "drive-control", type: "lfo", params: { rate: 2 } },
    { id: "drive-gate", type: "clock", params: { bpm: 240 } },
  ];
  const from = { audio: "drive-audio.out", control: "drive-control.out", gate: "drive-gate.tick" };
  return {
    modules: [...drivers, { id: "dut-1", type: spec.type, params: params(spec, setting) }],
    cables: spec.inputs.map((port) => {
      const [module, out] = from[port.signal].split(".");
      return { from: { module, port: out }, to: { module: "dut-1", port: port.id } };
    }),
  };
}

// The peak of each output over the render, NaN if any sample was not finite.
function peaks(spec: ModuleSpec, setting: Setting): Map<string, number> {
  const engine = PiezoEngine.fromModule(wasm, SAMPLE_RATE);
  engine.loadPatch(rig(spec, setting));
  const peak = new Map(spec.outputs.map((p) => [p.id, 0]));
  for (let block = 0; block < (SECONDS * SAMPLE_RATE) / BLOCK; block++) {
    const status = engine.render(BLOCK);
    assert.equal(typeof status, "object", `render failed with ${String(status)}`);
    for (const port of spec.outputs) {
      for (const s of engine.moduleOutput("dut-1", port.id)) {
        const p = peak.get(port.id)!;
        peak.set(port.id, Number.isFinite(s) && !Number.isNaN(p) ? Math.max(p, Math.abs(s)) : NaN);
      }
    }
  }
  return peak;
}

for (const spec of catalog.modules) {
  test(`${spec.type} (${spec.label}) stays finite and bounded at every extreme`, () => {
    for (const setting of ["default", "min", "max"] as const) {
      const peak = peaks(spec, setting);
      for (const port of spec.outputs) {
        const p = peak.get(port.id)!;
        assert.ok(!Number.isNaN(p), `${port.id} not finite with knobs at ${setting}`);
        assert.ok(
          p <= LIMIT[port.signal],
          `${port.id} reaches ${p} with knobs at ${setting}, past ${LIMIT[port.signal]}`,
        );
      }
      // Something comes out at the defaults, unless the module waits for notes you play.
      if (setting === "default" && spec.behavior !== "live" && spec.outputs.length > 0) {
        assert.ok(
          [...peak.values()].some((p) => p > 1e-4),
          `every output is silent at the defaults`,
        );
      }
    }
  });
}
