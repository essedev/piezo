// The display modules show what they receive: the scope stands a steady wave still from a
// rising zero crossing, the spectrum puts a tone's energy in the band of its pitch.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PiezoEngine } from "../../bindings/js/piezo_engine.ts";

const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));
const SAMPLE_RATE = 48000;

function rig(type: string, params: Record<string, number>): PiezoEngine {
  const engine = PiezoEngine.fromModule(wasm, SAMPLE_RATE);
  engine.loadPatch({
    modules: [
      // A pure sine (the FM oscillator with no modulation) at 440 Hz, 9 semitones over C4.
      { id: "tone-1", type: "fm", params: { index: 0, feedback: 0, level: 0.5, tune: 9 } },
      { id: "view-1", type, params },
    ],
    cables: [{ from: { module: "tone-1", port: "out" }, to: { module: "view-1", port: "in" } }],
  });
  engine.render(4096);
  engine.render(4096);
  return engine;
}

function display(engine: PiezoEngine, type: string): Float32Array {
  const spec = engine.catalog.modules.find((m) => m.type === type)!;
  return engine.displayView(engine.slotOf("view-1"), spec.display_size)!.slice();
}

test("the scope starts its frame on a rising zero crossing and shows the wave", () => {
  const engine = rig("scope", { window: 10, zoom: 1 });
  const frame = display(engine, "scope");
  const traceA = frame.subarray(0, 256);
  assert.ok(traceA[0] >= 0 && traceA[0] < 0.1, `frame starts at ${traceA[0]}`);
  assert.ok(traceA[1] > traceA[0], "and rises");
  const peak = Math.max(...traceA.map(Math.abs));
  assert.ok(peak > 0.4 && peak <= 0.51, `the sine reaches ${peak}`);
  assert.ok(Math.abs(frame[512] - peak) < 0.05, `peak reading ${frame[512]}`);
  // 10 ms of 440 Hz is 4.4 cycles: about 9 rising crossings in the frame.
  let rising = 0;
  for (let i = 1; i < 256; i++) if (traceA[i - 1] <= 0 && traceA[i] > 0) rising++;
  assert.ok(rising >= 3 && rising <= 5, `${rising} rising crossings`);
});

test("the spectrum shows a tone in the band of its pitch, near 0 dB at full scale", () => {
  const engine = rig("spectrum", { smoothing: 0 });
  const bands = display(engine, "spectrum");
  const loudest = bands.indexOf(Math.max(...bands));
  const hz = (band: number) => 20 * Math.pow(1000, (band + 0.5) / 128);
  assert.ok(hz(loudest) > 400 && hz(loudest) < 480, `loudest band at ${hz(loudest)} Hz`);
  // Level 0.5 is 6 dB under full scale.
  assert.ok(Math.abs(bands[loudest] + 6) < 1.5, `tone at ${bands[loudest]} dB`);
  assert.ok(bands[10] < -60, `a band far below is at ${bands[10]} dB`);
});
