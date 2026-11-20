// The analysis of the output (engine/src/analysis.h) sees what plays: a sine in the band of its
// pitch and in the direction of its note on the circle of fifths, drum hits as attacks.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import type { PatchSound } from "../../bindings/js/patch.ts";
import { PiezoEngine } from "../../bindings/js/piezo_engine.ts";

const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));
// Analysis::Field in analysis.h.
const RMS = 0,
  ONSETS = 2,
  HARMONY_X = 4,
  HARMONY_Y = 5,
  BANDS_AT = 8,
  LEFT_AT = 136;

function analysed(patch: PatchSound, seconds: number): Float32Array {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(patch);
  engine.setAnalysis(true);
  for (let done = 0; done < seconds * 48000; done += 4096) engine.render(4096);
  return engine.analysisView().slice();
}

const sine: PatchSound = {
  modules: [
    { id: "tone", type: "fm", params: { index: 0, level: 0.5, tune: 9 } },
    { id: "out", type: "output", params: { volume: 1 } },
  ],
  cables: [{ from: { module: "tone", port: "out" }, to: { module: "out", port: "left" } }],
};

test("a sine at A4 is loud in its band and points to A on the circle of fifths", () => {
  const a = analysed(sine, 1);
  assert.ok(Math.abs(a[RMS] - 0.5 / Math.SQRT2) < 0.02, `rms ${a[RMS]}`);
  const bands = [...a.subarray(BANDS_AT, BANDS_AT + 32)];
  const loudest = bands.indexOf(Math.max(...bands));
  const hz = 30 * Math.pow(16000 / 30, (loudest + 0.5) / 32);
  assert.ok(hz > 330 && hz < 600, `loudest band around ${hz} Hz`);
  // A is the 4th step of the circle of fifths from C: a quarter turn.
  const angle = Math.atan2(a[HARMONY_Y], a[HARMONY_X]);
  assert.ok(Math.abs(angle - Math.PI / 2) < 0.2, `A at ${angle} rad`);
  assert.ok(Math.hypot(a[HARMONY_X], a[HARMONY_Y]) > 0.9, "one note: a clear direction");
  // Mono into the left: both sides carry it, oldest sample first.
  assert.ok(Math.max(...a.subarray(LEFT_AT, LEFT_AT + 2048).map(Math.abs)) > 0.45);
});

test("drum hits count as attacks, a held tone does not", () => {
  const hits = analysed(
    {
      modules: [
        { id: "clock", type: "clock", params: { bpm: 120, division: 1 } },
        { id: "drum", type: "drum", params: {} },
        { id: "out", type: "output", params: { volume: 1 } },
      ],
      cables: [
        { from: { module: "clock", port: "tick" }, to: { module: "drum", port: "gate" } },
        { from: { module: "drum", port: "out" }, to: { module: "out", port: "left" } },
      ],
    },
    4,
  );
  assert.ok(hits[ONSETS] >= 6 && hits[ONSETS] <= 9, `${hits[ONSETS]} attacks in 8 beats`);
  assert.ok(analysed(sine, 4)[ONSETS] <= 1, "a steady tone is not a rhythm");
});
