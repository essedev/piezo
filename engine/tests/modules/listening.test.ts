// Listening (engine.h, set_muted and set_probe): a muted cable sounds as if it were unplugged
// and comes back exactly, a probe plays one output as an output module would, and neither
// reaches a render.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { cableKey, type PatchSound } from "../../bindings/js/patch.ts";
import { PiezoEngine, type Listening } from "../../bindings/js/piezo_engine.ts";

const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));
const FRAMES = 4096;

// Two tones a fifth apart summed by the Fiume into the Altoparlante.
const duo: PatchSound = {
  modules: [
    { id: "high", type: "fm", params: { index: 0, level: 0.5, tune: 7 } },
    { id: "low", type: "fm", params: { index: 0, level: 0.5, tune: 0 } },
    { id: "mix", type: "mixer", params: {} },
    { id: "out", type: "output", params: { volume: 0.8 } },
  ],
  cables: [
    { from: { module: "high", port: "out" }, to: { module: "mix", port: "in1" } },
    { from: { module: "low", port: "out" }, to: { module: "mix", port: "in2" } },
    { from: { module: "mix", port: "left" }, to: { module: "out", port: "left" } },
    { from: { module: "mix", port: "right" }, to: { module: "out", port: "right" } },
  ],
};
const HIGH = cableKey(duo.cables[0]);

function rendered(patch: PatchSound, listening?: Listening, blocks = 4): Float32Array[] {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(patch);
  if (listening) engine.setListening(listening);
  return renders(engine, blocks);
}

function renders(engine: PiezoEngine, blocks: number): Float32Array[] {
  const out: Float32Array[] = [];
  for (let b = 0; b < blocks; b++) {
    const views = engine.render(FRAMES);
    if (typeof views === "number") throw new Error(`render failed: ${views}`);
    out.push(views[0].slice(), views[1].slice());
  }
  return out;
}

const without = (patch: PatchSound, key: string): PatchSound => ({
  ...patch,
  cables: patch.cables.filter((c) => cableKey(c) !== key),
});

test("a muted cable sounds exactly as the patch without it", () => {
  const muted = rendered(duo, { muted: new Set([HIGH]), probe: null });
  assert.deepEqual(muted, rendered(without(duo, HIGH)));
  assert.notDeepEqual(muted, rendered(duo));
});

test("unmuting brings the cable back, and the modules keep playing meanwhile", () => {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(duo);
  engine.setListening({ muted: new Set([HIGH]), probe: null });
  renders(engine, 2);
  engine.setListening({ muted: new Set(), probe: null });
  // The oscillator ran while muted, so the second half matches the full patch at that time.
  assert.deepEqual(renders(engine, 2), rendered(duo).slice(4));
});

test("a mute set before its cable exists applies when the cable is connected", () => {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(without(duo, HIGH));
  engine.setListening({ muted: new Set([HIGH]), probe: null });
  engine.syncPatch(duo);
  assert.deepEqual(renders(engine, 4), rendered(without(duo, HIGH)));
});

test("a probe plays one output as an output module at its default volume would", () => {
  const alone: PatchSound = {
    modules: [
      { id: "low", type: "fm", params: { index: 0, level: 0.5, tune: 0 } },
      { id: "out", type: "output", params: { volume: 0.8 } },
    ],
    cables: [{ from: { module: "low", port: "out" }, to: { module: "out", port: "left" } }],
  };
  const probed = rendered(duo, { muted: new Set(), probe: { module: "low", port: "out" } });
  assert.deepEqual(probed, rendered(alone));
});

test("a probe goes off with its module and comes back with it", () => {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(duo);
  engine.setListening({ muted: new Set(), probe: { module: "high", port: "out" } });
  const gone: PatchSound = {
    modules: duo.modules.filter((m) => m.id !== "high"),
    cables: duo.cables.filter((c) => c.from.module !== "high"),
  };
  engine.syncPatch(gone);
  const [left] = renders(engine, 1);
  assert.ok(Math.max(...left.map(Math.abs)) > 0.1, "the speakers play again");
  // A new "high" starts from scratch, as in a fresh engine that probes it from the start.
  engine.syncPatch(duo);
  assert.deepEqual(
    renders(engine, 1),
    rendered(duo, { muted: new Set(), probe: { module: "high", port: "out" } }, 1),
  );
});

test("a moment renders the whole patch whatever is muted or probed", () => {
  const engine = PiezoEngine.fromModule(wasm, 48000);
  engine.loadPatch(duo);
  engine.setListening({ muted: new Set([HIGH]), probe: { module: "low", port: "out" } });
  const [left] = engine.renderMoment(duo, [], 0.2);
  const fresh = PiezoEngine.fromModule(wasm, 48000).renderMoment(duo, [], 0.2);
  assert.deepEqual(left, fresh[0]);
});
