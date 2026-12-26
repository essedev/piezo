/**
 * How many engines the audio thread holds (docs/features/songs.md #The page (P5)): the page plays a
 * song with one engine per track, all in one AudioWorklet, so the cost of a track is the cost
 * of an engine. Renders the heaviest track of "Patch Test, Berlin minimal" (the lead: two
 * clocks, two sequencers, an echo and a room) in 128-frame blocks, as the worklet does, with
 * 1 to 16 engines side by side, and reports the share of real time spent. From the repo:
 *
 *     node experiments/song-load/measure.ts
 *
 * Node runs the same engine.wasm as the browser; a busy laptop or a slower machine costs more.
 */

import { readFileSync } from "node:fs";
import { ENGINE_IMPORTS, PiezoEngine } from "../../engine/bindings/js/piezo_engine.ts";
import type { PatchSound } from "../../engine/bindings/js/patch.ts";

const RATE = 48000;
const BLOCK = 128;
const SECONDS = 10;

const m = (id: string, type: string, params: Record<string, number>) => ({ id, type, params });
const c = (a: string, b: string) => {
  const [fm, fp] = a.split(".");
  const [tm, tp] = b.split(".");
  return { from: { module: fm, port: fp }, to: { module: tm, port: tp } };
};

// The lead of Berlin minimal, as in production.
const LEAD = {
  modules: [
    m("pendolo-2", "clock", { bpm: 128, division: 4 }),
    m("pendolo-3", "clock", { bpm: 128, division: 1 }),
    m("carillon-1", "sequencer", { length: 8, note1: -12, note2: 0, note3: -12, note4: -9 }),
    m("ingranaggio-2", "divider", { ratio: 16 }),
    m("carillon-2", "sequencer", { length: 4, note3: 5, note4: 3 }),
    m("ingranaggio-1", "divider", { ratio: 32 }),
    m("marea-1", "lfo", { rate: 0.066, seed: 1, shape: 0, amount: 0.35 }),
    m("marea-2", "lfo", { rate: 0.1, seed: 7, shape: 1, amount: 0.4 }),
    m("cristallo-1", "osc", { tune: -12, drift: 0.05, level: 0.8, shape: 0.35 }),
    m("respiro-1", "env", { decay: 0.08, attack: 0.0112, release: 0.08, sustain: 0 }),
    m("prisma-1", "ladder", { cutoff: 1200, cv_amount: 4.2, resonance: 0.5 }),
    m("valvola-1", "vca", { gain: 0.57 }),
    m("valle-1", "delay", { mix: 0.3, time: 0.3516, tone: 2000, feedback: 0.45 }),
    m("grotta-1", "reverb", { mix: 0.2, damp: 0.7, size: 1.2, decay: 2.5 }),
    m("abaco-1", "math", { scale: 1, offset: 1 }),
    m("valvola-7", "vca", { gain: 1 }),
    m("altoparlante-1", "output", { volume: 0.6 }),
  ],
  cables: [
    c("pendolo-2.tick", "carillon-1.clock"),
    c("carillon-1.pitch", "cristallo-1.pitch"),
    c("carillon-1.gate", "respiro-1.gate"),
    c("pendolo-3.tick", "ingranaggio-2.clock"),
    c("ingranaggio-2.out", "carillon-2.clock"),
    c("carillon-2.pitch", "cristallo-1.pitch"),
    c("pendolo-3.tick", "ingranaggio-1.clock"),
    c("ingranaggio-1.out", "marea-1.reset"),
    c("marea-1.out", "prisma-1.cutoff_cv"),
    c("marea-2.out", "cristallo-1.shape_cv"),
    c("cristallo-1.out", "prisma-1.in"),
    c("respiro-1.out", "prisma-1.cutoff_cv"),
    c("prisma-1.out", "valvola-1.in"),
    c("respiro-1.out", "valvola-1.cv"),
    c("valvola-1.out", "valle-1.in"),
    c("valle-1.out", "grotta-1.in"),
    c("grotta-1.left", "valvola-7.in"),
    c("abaco-1.out", "valvola-7.cv"),
    c("valvola-7.out", "altoparlante-1.left"),
  ],
};

const wasm = new WebAssembly.Module(
  readFileSync(new URL("../../engine/build/engine.wasm", import.meta.url)),
);

function engine(): PiezoEngine {
  const e = new PiezoEngine(new WebAssembly.Instance(wasm, ENGINE_IMPORTS), RATE);
  // Every parameter the patch leaves out takes its default, as the page completes a patch.
  const modules = LEAD.modules.map((mod) => {
    const spec = e.catalog.modules.find((s) => s.type === mod.type)!;
    const params = Object.fromEntries(spec.params.map((p) => [p.id, p.default]));
    return { ...mod, params: { ...params, ...mod.params } };
  });
  e.loadPatch({ modules, cables: LEAD.cables } as PatchSound);
  return e;
}

const blocks = Math.ceil((SECONDS * RATE) / BLOCK);
console.log(`${SECONDS} s of the lead track, in blocks of ${BLOCK} frames`);
for (const count of [1, 2, 4, 8, 16]) {
  const engines = Array.from({ length: count }, engine);
  const started = performance.now();
  for (let b = 0; b < blocks; b++) for (const e of engines) e.render(BLOCK);
  const share = (performance.now() - started) / 1000 / SECONDS;
  console.log(`${String(count).padStart(2)} tracks: ${(share * 100).toFixed(1)}% of real time`);
}
