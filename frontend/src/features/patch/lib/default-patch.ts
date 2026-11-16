import { PATCH_SCHEMA_VERSION, type Patch } from "@engine/patch";

// The starting instrument: the Pendulum drives the Carillon, which plays the Crystal through
// the Prism and the Valve, shaped by the Breath. The Keyboard is patched in parallel: its
// pitch transposes the loop and its gate plays over it. Parameters not listed take the
// catalog defaults when the patch is parsed; positions sit on the 16 px grid.
export const DEFAULT_PATCH: Patch = {
  schema_version: PATCH_SCHEMA_VERSION,
  modules: [
    { id: "clock", type: "clock", params: { bpm: 104, division: 2 } },
    { id: "keyboard", type: "keyboard", params: {} },
    {
      id: "sequencer",
      type: "sequencer",
      params: {
        note1: -12,
        note2: 0,
        note3: 3,
        note4: 7,
        note5: -2,
        note6: 10,
        note7: 7,
        note8: 3,
        on6: 0,
      },
    },
    { id: "osc", type: "osc", params: { shape: 0.25 } },
    { id: "env", type: "env", params: { decay: 0.18, sustain: 0.35, release: 0.25 } },
    { id: "filter", type: "ladder", params: { cutoff: 500, resonance: 0.55, cv_amount: 3 } },
    { id: "vca", type: "vca", params: {} },
    { id: "output", type: "output", params: { volume: 0.5 } },
  ],
  cables: [
    { from: { module: "clock", port: "tick" }, to: { module: "sequencer", port: "clock" } },
    { from: { module: "sequencer", port: "pitch" }, to: { module: "osc", port: "pitch" } },
    { from: { module: "sequencer", port: "gate" }, to: { module: "env", port: "gate" } },
    { from: { module: "keyboard", port: "pitch" }, to: { module: "osc", port: "pitch" } },
    { from: { module: "keyboard", port: "gate" }, to: { module: "env", port: "gate" } },
    { from: { module: "osc", port: "out" }, to: { module: "filter", port: "in" } },
    { from: { module: "env", port: "out" }, to: { module: "filter", port: "cutoff_cv" } },
    { from: { module: "filter", port: "out" }, to: { module: "vca", port: "in" } },
    { from: { module: "env", port: "out" }, to: { module: "vca", port: "cv" } },
    { from: { module: "vca", port: "out" }, to: { module: "output", port: "left" } },
  ],
  layout: {
    modules: {
      clock: { x: 0, y: 0 },
      keyboard: { x: 0, y: 224 },
      sequencer: { x: 0, y: 432 },
      osc: { x: 336, y: 0 },
      env: { x: 624, y: 384 },
      filter: { x: 624, y: 0 },
      vca: { x: 912, y: 0 },
      output: { x: 1200, y: 32 },
    },
    cables: {
      "clock.tick>sequencer.clock": 0,
      "sequencer.pitch>osc.pitch": 1,
      "sequencer.gate>env.gate": 4,
      "keyboard.pitch>osc.pitch": 3,
      "keyboard.gate>env.gate": 5,
      "osc.out>filter.in": 2,
      "env.out>filter.cutoff_cv": 5,
      "filter.out>vca.in": 3,
      "env.out>vca.cv": 0,
      "vca.out>output.left": 1,
    },
  },
};
